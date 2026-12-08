import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { DocumentsServiceError } from '../../documents_client/documents.client.js';
import { defaultErrorCode, type ApiErrorBody } from './api-error.js';
import type { RequestWithId } from './request-id.middleware.js';

interface NormalizedError {
  status: number;
  code: string;
  message: string;
  field: string | null;
}

const DOCUMENTS_STATUS: Record<string, number> = {
  DOCS_NOT_CONFIGURED: HttpStatus.SERVICE_UNAVAILABLE,
  DOCS_TIMEOUT: HttpStatus.GATEWAY_TIMEOUT,
  DOCS_UNAVAILABLE: HttpStatus.SERVICE_UNAVAILABLE,
  DOCS_NOT_FOUND: HttpStatus.NOT_FOUND,
  DOCS_PAYLOAD_TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
  DOCS_REJECTED: HttpStatus.UNPROCESSABLE_ENTITY,
};

function isMulterLimit(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'LIMIT_FILE_SIZE'
  );
}

function normalize(exception: unknown): NormalizedError {
  if (exception instanceof DocumentsServiceError) {
    return {
      status: DOCUMENTS_STATUS[exception.code] ?? HttpStatus.SERVICE_UNAVAILABLE,
      code: exception.code,
      message: exception.message,
      field: null,
    };
  }

  if (isMulterLimit(exception)) {
    return {
      status: HttpStatus.PAYLOAD_TOO_LARGE,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'El archivo excede el tamaño máximo permitido.',
      field: 'file',
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const payload = exception.getResponse();

    if (typeof payload === 'string') {
      return {
        status,
        code: defaultErrorCode(status),
        message: payload,
        field: null,
      };
    }

    const body = payload as Record<string, unknown>;
    const rawMessage = body['message'];
    return {
      status,
      code:
        typeof body['code'] === 'string'
          ? body['code']
          : defaultErrorCode(status),
      message:
        typeof rawMessage === 'string'
          ? rawMessage
          : Array.isArray(rawMessage)
            ? rawMessage.join(', ')
            : exception.message,
      field: typeof body['field'] === 'string' ? body['field'] : null,
    };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'INTERNAL_ERROR',
    message: 'Error interno del servidor.',
    field: null,
  };
}

/**
 * F4: convierte cualquier excepcion REST en el cuerpo de error comun
 * (`code`, `message`, `field`, `requestId`) sin filtrar stacktraces.
 * Las respuestas que ya empezaron a transmitirse (streams) se dejan intactas.
 *
 * En contextos no HTTP (GraphQL) no existe request/response de Express:
 * el filtro registra el error real y lo devuelve para que Apollo lo
 * formatee, en lugar de fallar al leer `request.method`.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiException');

  catch(exception: unknown, host: ArgumentsHost): unknown {
    // GraphQL (y cualquier contexto no HTTP): se registra el error real y
    // se deja que Apollo lo formatee.
    if (host.getType<string>() !== 'http') {
      const { status, code } = normalize(exception);
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(
          `GraphQL respondio ${status} (${code})`,
          exception instanceof Error ? exception.stack : undefined,
        );
      }
      return exception;
    }

    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    if (response.headersSent) {
      return;
    }

    const request = ctx.getRequest<RequestWithId>();
    const { status, code, message, field } = normalize(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} respondio ${status} (${code})`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const body: ApiErrorBody = {
      code,
      message,
      field,
      requestId: request.requestId ?? '',
    };
    response.status(status).json(body);
  }
}