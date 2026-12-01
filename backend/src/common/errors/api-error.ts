import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * F4 / SOA: contrato de error comun a todos los servicios HTTP.
 *
 * Cuerpo REST (igual en `api`, `ai-service` y `documents-service`):
 *
 *   { "code": "MALWARE_DETECTED", "message": "...", "field": "file",
 *     "requestId": "..." }
 *
 * GraphQL conserva su forma estandar y expone el mismo `code` en
 * `extensions.code`. El `requestId` viaja en la cabecera `X-Request-Id`.
 */
export interface ApiErrorBody {
  code: string;
  message: string;
  field: string | null;
  requestId: string;
}

const STATUS_CODES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_ERROR',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'METHOD_NOT_ALLOWED',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.GONE]: 'GONE',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'UNSUPPORTED_MEDIA_TYPE',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'UNPROCESSABLE_ENTITY',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_ERROR',
  [HttpStatus.BAD_GATEWAY]: 'UPSTREAM_ERROR',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
  [HttpStatus.GATEWAY_TIMEOUT]: 'UPSTREAM_TIMEOUT',
};

/** Codigo estable para un status HTTP cuando el error no define uno. */
export function defaultErrorCode(status: number): string {
  return STATUS_CODES[status] ?? 'INTERNAL_ERROR';
}

/**
 * Error HTTP con codigo de negocio estable. Los controladores REST lo usan
 * para conservar el codigo del dominio (p. ej. `MALWARE_DETECTED`) en vez de
 * perderlo al convertir a `HttpException`.
 */
export class ApiError extends HttpException {
  readonly code: string;
  readonly field: string | null;

  constructor(
    code: string,
    message: string,
    status: number,
    field: string | null = null,
  ) {
    super({ code, message, field }, status);
    this.code = code;
    this.field = field;
  }

  /**
   * Adapta un error de dominio (con `code`, `httpStatus` y `field`) al
   * contrato HTTP. Devuelve `null` si no parece un error de dominio.
   */
  static fromDomain(error: unknown): ApiError | null {
    if (typeof error !== 'object' || error === null) {
      return null;
    }
    const candidate = error as {
      code?: unknown;
      message?: unknown;
      httpStatus?: unknown;
      field?: unknown;
    };
    if (typeof candidate.message !== 'string') {
      return null;
    }
    const status =
      typeof candidate.httpStatus === 'number'
        ? candidate.httpStatus
        : HttpStatus.BAD_REQUEST;
    return new ApiError(
      typeof candidate.code === 'string'
        ? candidate.code
        : defaultErrorCode(status),
      candidate.message,
      status,
      typeof candidate.field === 'string' ? candidate.field : null,
    );
  }
}
