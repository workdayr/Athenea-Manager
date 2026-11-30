import { Injectable, Logger } from '@nestjs/common';
import { prisma } from '../db/prisma.js';
import { AiClientService, AiServiceError } from './ai-client.service.js';
import {
  AI_ADMIN_ROLES,
  AI_DOC_TYPE_LABELS,
  AI_INDEX_BACKOFF_BASE_MS,
  AI_INDEX_BACKOFF_MAX_MS,
  AI_INDEX_BATCH_SIZE,
  resolveAiContentBaseUrl,
  resolveAiIndexMaxAttempts,
} from './ai-index.constants.js';

export interface AiIndexSummary {
  scanned: number;
  indexed: number;
  deleted: number;
  retrying: number;
  failed: number;
}

interface AiIndexJobRow {
  id: number;
  source_type: string;
  source_id: string;
  operation: 'UPSERT' | 'DELETE';
  attempts: number;
}

interface AiIndexPayload {
  sourceType: string;
  sourceId: string;
  projectId: number | null;
  title: string;
  documentType: string;
  visibility: 'institutional' | 'team' | 'shared';
  roleAccess: string[];
  content?: string;
  contentUrl?: string;
}

/**
 * F2-08 / SOA: publica al `ai-service` los trabajos pendientes de la outbox.
 *
 * El worker no lee el volumen de uploads ni tablas ajenas: para un PDF de
 * proyecto envía una `contentUrl` interna y el `ai-service` la descarga por
 * HTTP con el token de servicio.
 */
@Injectable()
export class AiIndexService {
  private readonly logger = new Logger(AiIndexService.name);

  constructor(private readonly ai: AiClientService) {}

  /** Procesa un lote de trabajos pendientes; expuesto para pruebas. */
  async processPending(now: Date = new Date()): Promise<AiIndexSummary> {
    const jobs = (await prisma.ai_Index_Job.findMany({
      where: {
        status: 'Pending',
        next_attempt_at: { lte: now },
      },
      orderBy: { id: 'asc' },
      take: AI_INDEX_BATCH_SIZE,
    })) as AiIndexJobRow[];

    const summary: AiIndexSummary = {
      scanned: jobs.length,
      indexed: 0,
      deleted: 0,
      retrying: 0,
      failed: 0,
    };
    const maxAttempts = resolveAiIndexMaxAttempts();

    for (const job of jobs) {
      try {
        const outcome = await this.processJob(job);
        if (outcome === 'indexed') {
          summary.indexed += 1;
        } else {
          summary.deleted += 1;
        }
      } catch (error) {
        await this.markFailure(job, error, maxAttempts);
        if (job.attempts + 1 >= maxAttempts) {
          summary.failed += 1;
        } else {
          summary.retrying += 1;
        }
      }
    }

    return summary;
  }

  private async processJob(job: AiIndexJobRow): Promise<'indexed' | 'deleted'> {
    if (job.operation === 'DELETE') {
      await this.deleteRemote(job.source_type, job.source_id);
      await prisma.ai_Index_Job.delete({ where: { id: job.id } });
      return 'deleted';
    }

    const payload = await this.buildPayload(job.source_type, job.source_id);
    if (!payload) {
      // La fila ya no existe: el estado correcto en la IA es "sin fragmentos".
      await this.deleteRemote(job.source_type, job.source_id);
      await prisma.ai_Index_Job.delete({ where: { id: job.id } });
      return 'deleted';
    }

    await this.ai.post('/v1/index', payload);
    await prisma.ai_Index_Job.delete({ where: { id: job.id } });
    return 'indexed';
  }

  private async buildPayload(
    sourceType: string,
    sourceId: string,
  ): Promise<AiIndexPayload | null> {
    if (sourceType !== 'project_document') {
      // El corpus institucional vive en `ai.documents` y lo indexa el propio
      // ai-service: el backend nunca lee ni publica esa fuente.
      this.logger.warn(`Tipo de fuente desconocido en la outbox RAG: ${sourceType}`);
      return null;
    }

    const documentId = Number(sourceId);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      return null;
    }
    const document = await prisma.projectDocument.findUnique({
      where: { document_id: documentId },
    });
    if (!document) {
      return null;
    }

    // El ai-service solo extrae texto de PDFs. Evidencia de imagen u hoja de
    // cálculo se queda fuera del índice (y se purga si antes estuvo).
    if (!isPdfDocument(document)) {
      this.logger.log(
        `Documento ${document.document_id} omitido del RAG: ${document.mime_type ?? 'tipo desconocido'}.`,
      );
      return null;
    }

    const documentType =
      AI_DOC_TYPE_LABELS[String(document.doc_type)] ?? String(document.doc_type);
    const shared = document.visibility === 'Shared_with_administration';

    return {
      sourceType,
      sourceId,
      projectId: document.project_id,
      title:
        document.file_name ??
        `${documentType} del proyecto ${document.project_id}`,
      documentType,
      visibility: shared ? 'shared' : 'team',
      roleAccess: shared ? [...AI_ADMIN_ROLES] : [],
      contentUrl: `${resolveAiContentBaseUrl()}/v1/internal/ai/documents/project_document/${document.document_id}/content`,
    };
  }

  private async deleteRemote(sourceType: string, sourceId: string): Promise<void> {
    try {
      await this.ai.delete(
        `/v1/index/${encodeURIComponent(sourceType)}/${encodeURIComponent(sourceId)}`,
      );
    } catch (error) {
      // Un 404 significa que ya no había fragmentos: el objetivo está cumplido.
      if (error instanceof AiServiceError && error.status === 404) {
        return;
      }
      throw error;
    }
  }

  private async markFailure(
    job: AiIndexJobRow,
    error: unknown,
    maxAttempts: number,
  ): Promise<void> {
    const attempts = job.attempts + 1;
    const failed = attempts >= maxAttempts;
    const backoff = Math.min(
      AI_INDEX_BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1),
      AI_INDEX_BACKOFF_MAX_MS,
    );
    const message =
      error instanceof Error ? error.message : String(error);

    try {
      await prisma.ai_Index_Job.update({
        where: { id: job.id },
        data: {
          attempts,
          status: failed ? 'Failed' : 'Pending',
          next_attempt_at: new Date(Date.now() + backoff),
          last_error: message.slice(0, 2000),
        },
      });
    } catch (updateError) {
      this.logger.error(
        `No se pudo actualizar el trabajo RAG ${job.id}.`,
        updateError as Error,
      );
      return;
    }

    if (failed) {
      this.logger.error(
        `Trabajo RAG ${job.id} (${job.source_type}:${job.source_id}) agotó ` +
          `${maxAttempts} intentos: ${message}`,
      );
    } else {
      this.logger.warn(
        `Trabajo RAG ${job.id} falló (intento ${attempts}/${maxAttempts}); ` +
          `reintento en ${backoff} ms: ${message}`,
      );
    }
  }
}

function isPdfDocument(document: {
  mime_type: string | null;
  file_name: string | null;
}): boolean {
  if (document.mime_type) {
    return document.mime_type === 'application/pdf';
  }
  // Filas legacy: sin mime_type se decide por la extensión. Si tampoco hay
  // nombre, se asume PDF (comportamiento previo a F3).
  if (!document.file_name) {
    return true;
  }
  return document.file_name.toLowerCase().endsWith('.pdf');
}
