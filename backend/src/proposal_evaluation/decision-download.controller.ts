import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Res,
  UseGuards,
} from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { createReadStream, statSync } from 'node:fs';
import { ApiError } from '../common/errors/api-error.js';
import {
  DocumentsServiceError,
  openDocumentFile,
} from '../documents_client/documents.client.js';
import { CurrentUser } from '../projects/current-user.decorator.js';
import {
  SessionGuard,
  type AuthenticatedUser,
} from '../projects/session.guard.js';
import { DECISION_REPORT_ERROR_CODES } from './decision-report.constants.js';
import { getDecisionReportForDownload } from './decision-report.service.js';

/**
 * F1-10 / RF-019: descarga del dictamen PDF (REST con sesion Bearer).
 * GET /decisions/:evaluationId/report
 *
 * F3: el PDF se sirve desde documents-service. Los dictámenes legacy que
 * todavía tengan `file_path` se leen del volumen del backend.
 */
@ApiTags('Evaluaciones')
@ApiBearerAuth()
@Controller('decisions')
export class DecisionDownloadController {
  @Get(':evaluationId/report')
  @ApiOperation({ summary: 'Descarga el dictamen PDF de una evaluación' })
  @ApiProduces('application/pdf')
  @UseGuards(SessionGuard)
  async download(
    @Param('evaluationId', ParseIntPipe) evaluationId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const report = await getDecisionReportForDownload(user, evaluationId);

      if (report.fileId) {
        const opened = await openDocumentFile(report.fileId);
        res.setHeader('Content-Type', 'application/pdf');
        if (opened.contentLength !== null) {
          res.setHeader('Content-Length', opened.contentLength);
        }
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${encodeURIComponent(report.fileName)}"`,
        );
        opened.stream.pipe(res);
        return;
      }

      if (!report.path) {
        throw new HttpException(
          'El archivo del dictamen no está disponible.',
          HttpStatus.NOT_FOUND,
        );
      }
      const stat = statSync(report.path);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', stat.size);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(report.fileName)}"`,
      );
      createReadStream(report.path).pipe(res);
    } catch (error) {
      if (error instanceof GraphQLError) {
        const code = error.extensions?.['code'];
        const status =
          code === DECISION_REPORT_ERROR_CODES.NOT_FOUND
            ? HttpStatus.NOT_FOUND
            : code === DECISION_REPORT_ERROR_CODES.FORBIDDEN
              ? HttpStatus.FORBIDDEN
              : HttpStatus.CONFLICT;
        throw new HttpException(error.message, status);
      }
      if (error instanceof DocumentsServiceError) {
        throw new ApiError(
          error.code,
          error.code === 'DOCS_NOT_FOUND'
            ? 'El archivo del dictamen no está disponible.'
            : 'El almacenamiento de documentos no está disponible en este momento.',
          error.code === 'DOCS_NOT_FOUND'
            ? HttpStatus.NOT_FOUND
            : error.code === 'DOCS_TIMEOUT'
              ? HttpStatus.GATEWAY_TIMEOUT
              : HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw error;
    }
  }
}
