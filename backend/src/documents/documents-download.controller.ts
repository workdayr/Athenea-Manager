import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { ApiError } from '../common/errors/api-error.js';
import { prisma } from '../db/prisma.js';
import {
  DocumentsServiceError,
  openDocumentFile,
} from '../documents_client/documents.client.js';
import { CurrentUser } from '../projects/current-user.decorator.js';
import { SessionGuard, type AuthenticatedUser } from '../projects/session.guard.js';
import {
  generateDownloadToken,
  verifyDownloadToken,
} from './document-token.service.js';
import { isInstitutionalRole } from './documents.policy.js';

@ApiTags('Documentos')
@ApiBearerAuth()
@Controller('documents')
export class DocumentsDownloadController {
  /**
   * F1-05: Solicitar URL firmada de descarga (requiere sesión Bearer).
   * GET /documents/:id/download
   */
  @Get(':id/download')
  @ApiOperation({ summary: 'Solicita una URL firmada de descarga' })
  @UseGuards(SessionGuard)
  async getDownloadUrl(
    @Param('id', ParseIntPipe) documentId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const document = await prisma.projectDocument.findUnique({
      where: { document_id: documentId },
      include: {
        project: {
          include: {
            projectUsers: {
              where: { user_id: user.id },
            },
          },
        },
      },
    });

    if (!document) {
      throw new HttpException('El documento no existe.', HttpStatus.NOT_FOUND);
    }

    const isMember = document.project.projectUsers.length > 0;
    const isInstitutional = isInstitutionalRole(user.role);

    // Si es miembro del equipo: acceso total.
    // Si no es miembro pero es rol institucional: solo si es Shared_with_administration.
    if (!isMember) {
      if (!isInstitutional) {
        throw new HttpException(
          'No tienes permiso para descargar este documento.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (document.visibility !== 'Shared_with_administration') {
        throw new HttpException(
          'Este documento está restringido al equipo del proyecto.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const { token, expiresAt } = generateDownloadToken(documentId, user.id);
    const downloadUrl = `/api/documents/${documentId}/file?token=${encodeURIComponent(token)}`;

    return {
      documentId,
      url: downloadUrl,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * F1-05: Stream del archivo protegido mediante token HMAC.
   * GET /documents/:id/file?token=...
   *
   * F3: el binario se pide al documents-service por la red interna. Las filas
   * legacy sin `file_id` siguen sirviéndose desde el volumen del backend.
   */
  @Get(':id/file')
  @ApiOperation({ summary: 'Descarga el archivo con el token firmado' })
  @ApiProduces('application/octet-stream')
  async streamFile(
    @Param('id', ParseIntPipe) documentId: number,
    @Query('token') token: string,
    @Res() res: Response,
  ) {
    if (!token) {
      throw new HttpException('Falta el token de descarga.', HttpStatus.UNAUTHORIZED);
    }

    const verification = verifyDownloadToken(token, documentId);
    if (!verification.valid) {
      if (verification.expired) {
        throw new HttpException(
          verification.reason ?? 'El token ha expirado.',
          HttpStatus.GONE, // 410 Gone según el plan
        );
      }
      throw new HttpException(
        verification.reason ?? 'Token de descarga inválido.',
        HttpStatus.FORBIDDEN,
      );
    }

    const document = await prisma.projectDocument.findUnique({
      where: { document_id: documentId },
    });

    if (!document) {
      throw new HttpException('El documento no existe.', HttpStatus.NOT_FOUND);
    }

    const fileName = document.file_name ?? `document_${documentId}.pdf`;

    if (document.file_id) {
      try {
        const opened = await openDocumentFile(document.file_id);
        res.setHeader(
          'Content-Type',
          document.mime_type ?? opened.contentType,
        );
        if (opened.contentLength !== null) {
          res.setHeader('Content-Length', opened.contentLength);
        }
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(fileName)}"`,
        );
        opened.stream.pipe(res);
        return;
      } catch (error) {
        throw mapDocumentsError(error);
      }
    }

    // Compatibilidad con filas anteriores a F3.
    if (!document.file_url) {
      throw new HttpException(
        'El archivo físico no se encuentra disponible.',
        HttpStatus.NOT_FOUND,
      );
    }
    const filePath = resolve(document.file_url);
    if (!existsSync(filePath)) {
      throw new HttpException(
        'El archivo físico no se encuentra disponible.',
        HttpStatus.NOT_FOUND,
      );
    }

    const stat = statSync(filePath);
    res.setHeader('Content-Type', document.mime_type ?? 'application/pdf');
    res.setHeader('Content-Length', stat.size);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(fileName)}"`,
    );

    createReadStream(filePath).pipe(res);
  }
}

function mapDocumentsError(error: unknown): ApiError {
  if (error instanceof DocumentsServiceError) {
    if (error.code === 'DOCS_NOT_FOUND') {
      return new ApiError(
        'DOCS_NOT_FOUND',
        'El archivo físico no se encuentra disponible.',
        HttpStatus.NOT_FOUND,
      );
    }
    return new ApiError(
      error.code,
      'El almacenamiento de documentos no está disponible en este momento.',
      error.code === 'DOCS_TIMEOUT'
        ? HttpStatus.GATEWAY_TIMEOUT
        : HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
  return new ApiError(
    'INTERNAL_ERROR',
    'No se pudo descargar el documento.',
    HttpStatus.INTERNAL_SERVER_ERROR,
  );
}
