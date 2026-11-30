import {
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiExcludeController } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { prisma } from '../db/prisma.js';
import {
  DocumentsServiceError,
  openDocumentFile,
} from '../documents_client/documents.client.js';

/**
 * Endpoint interno para que el `ai-service` descargue el contenido de un
 * documento sin leer la base de datos ni el volumen compartido.
 *
 * No se publica en el gateway: solo lo alcanza la red interna de servicios.
 * Autenticación: `X-AI-Token` (mismo secreto servicio-a-servicio).
 *
 * F3: el binario vive en documents-service; este controlador conserva la
 * autorización de alcance y hace de proxy interno.
 */
@ApiExcludeController()
@Controller('internal/ai/documents')
export class InternalAiContentController {
  @Get(':sourceType/:sourceId/content')
  async getContent(
    @Param('sourceType') sourceType: string,
    @Param('sourceId') sourceId: string,
    @Headers('x-ai-token') token: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    this.assertServiceToken(token);

    if (sourceType !== 'project_document') {
      throw new HttpException(
        'Fuente no soportada por este endpoint.',
        HttpStatus.NOT_FOUND,
      );
    }

    const documentId = Number(sourceId);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      throw new HttpException(
        'Identificador de documento inválido.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const document = await prisma.projectDocument.findUnique({
      where: { document_id: documentId },
    });
    if (!document) {
      throw new HttpException(
        'El documento no existe.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (document.file_id) {
      try {
        const opened = await openDocumentFile(document.file_id);
        res.setHeader('Content-Type', document.mime_type ?? opened.contentType);
        if (opened.contentLength !== null) {
          res.setHeader('Content-Length', opened.contentLength);
        }
        res.setHeader('Cache-Control', 'no-store');
        opened.stream.pipe(res);
        return;
      } catch (error) {
        throw mapDocumentsError(error);
      }
    }

    // Compatibilidad con filas anteriores a F3.
    if (!document.file_url) {
      throw new HttpException(
        'El archivo físico no está disponible.',
        HttpStatus.NOT_FOUND,
      );
    }
    const filePath = resolve(document.file_url);
    if (!existsSync(filePath)) {
      throw new HttpException(
        'El archivo físico no está disponible.',
        HttpStatus.NOT_FOUND,
      );
    }

    const stat = statSync(filePath);
    res.setHeader('Content-Type', document.mime_type ?? 'application/pdf');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'no-store');

    createReadStream(filePath).pipe(res);
  }

  private assertServiceToken(token: string | undefined): void {
    const expected = process.env['AI_SERVICE_TOKEN'];
    if (!expected) {
      throw new HttpException(
        'La indexación no está configurada en este entorno.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!token) {
      throw new HttpException(
        'Token de servicio requerido.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const provided = Buffer.from(token);
    const wanted = Buffer.from(expected);
    if (
      provided.length !== wanted.length ||
      !timingSafeEqual(provided, wanted)
    ) {
      throw new HttpException(
        'Token de servicio inválido.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}

function mapDocumentsError(error: unknown): HttpException {
  if (error instanceof DocumentsServiceError) {
    if (error.code === 'DOCS_NOT_FOUND') {
      return new HttpException(
        'El archivo físico no está disponible.',
        HttpStatus.NOT_FOUND,
      );
    }
    return new HttpException(
      'El almacenamiento de documentos no está disponible en este momento.',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
  return new HttpException(
    'No se pudo obtener el contenido del documento.',
    HttpStatus.INTERNAL_SERVER_ERROR,
  );
}
