import type { PrismaClient } from '../generated/prisma/client.js';

export type AiIndexSourceType =
  | 'institutional_document'
  | 'project_document';

export type AiIndexOperation = 'UPSERT' | 'DELETE';

/** Lo mínimo que necesita el helper; sirve tanto para `prisma` como para `tx`. */
type AiIndexDb = Pick<PrismaClient, 'ai_Index_Job'>;

/**
 * Encola (o coalesce) un trabajo de indexación en la misma transacción que
 * el cambio de negocio. Si ya existe un trabajo para la fuente, se reutiliza
 * y se marca como pendiente con el último tipo de operación.
 */
export async function enqueueAiIndexJob(
  db: AiIndexDb,
  sourceType: AiIndexSourceType,
  sourceId: string | number,
  operation: AiIndexOperation,
): Promise<void> {
  const id = String(sourceId);

  await db.ai_Index_Job.upsert({
    where: {
      source_type_source_id: {
        source_type: sourceType,
        source_id: id,
      },
    },
    create: {
      source_type: sourceType,
      source_id: id,
      operation,
      status: 'Pending',
      next_attempt_at: new Date(),
    },
    update: {
      operation,
      status: 'Pending',
      attempts: 0,
      next_attempt_at: new Date(),
      last_error: null,
    },
  });
}
