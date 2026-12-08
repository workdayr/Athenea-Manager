import { HttpException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { DocumentsServiceError } from '../../documents_client/documents.client.js';
import { ApiError } from './api-error.js';
import { ApiExceptionFilter } from './api-exception.filter.js';

function createHost(request: Record<string, unknown>, response: Record<string, unknown>) {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
}

function createResponse() {
  return {
    headersSent: false,
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
}

const request = { method: 'POST', url: '/v1/projects/1/evidence', requestId: 'req-12345678' };

describe('ApiExceptionFilter (F4)', () => {
  it('expone code, message, field y requestId', () => {
    const response = createResponse();
    const filter = new ApiExceptionFilter();

    filter.catch(
      new ApiError('MALWARE_DETECTED', 'Archivo infectado.', 422, 'file'),
      createHost(request, response),
    );

    expect(response.status).toHaveBeenCalledWith(422);
    expect(response.json).toHaveBeenCalledWith({
      code: 'MALWARE_DETECTED',
      message: 'Archivo infectado.',
      field: 'file',
      requestId: 'req-12345678',
    });
  });

  it('asigna un codigo estable a HttpException sin codigo', () => {
    const response = createResponse();
    new ApiExceptionFilter().catch(
      new HttpException('No autorizado.', HttpStatus.UNAUTHORIZED),
      createHost(request, response),
    );

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'UNAUTHORIZED', message: 'No autorizado.' }),
    );
  });

  it('traduce los errores del documents-service', () => {
    const response = createResponse();
    new ApiExceptionFilter().catch(
      new DocumentsServiceError('DOCS_REJECTED', 'El archivo fue rechazado.', 422),
      createHost(request, response),
    );

    expect(response.status).toHaveBeenCalledWith(422);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'DOCS_REJECTED', requestId: 'req-12345678' }),
    );
  });

  it('no filtra detalles internos en errores desconocidos', () => {
    const response = createResponse();
    new ApiExceptionFilter().catch(
      new Error('password=secreto'),
      createHost(request, response),
    );

    expect(response.status).toHaveBeenCalledWith(500);
    const body = response.json.mock.calls[0][0] as Record<string, unknown>;
    expect(body['code']).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('secreto');
  });

  it('no responde si la respuesta ya empezo a transmitirse', () => {
    const response = { ...createResponse(), headersSent: true };
    new ApiExceptionFilter().catch(new Error('tarde'), createHost(request, response));

    expect(response.status).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });

  it('traduce el limite de tamano de multer a 413', () => {
    const response = createResponse();
    const error = Object.assign(new Error('File too large'), {
      code: 'LIMIT_FILE_SIZE',
    });

    new ApiExceptionFilter().catch(error, createHost(request, response));

    expect(response.status).toHaveBeenCalledWith(413);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PAYLOAD_TOO_LARGE', field: 'file' }),
    );
  });
});
