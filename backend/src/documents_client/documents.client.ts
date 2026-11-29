import { Logger } from '@nestjs/common';
import { Readable } from 'node:stream';

export type DocumentsServiceErrorCode =
  | 'DOCS_NOT_CONFIGURED'
  | 'DOCS_TIMEOUT'
  | 'DOCS_UNAVAILABLE'
  | 'DOCS_NOT_FOUND'
  | 'DOCS_PAYLOAD_TOO_LARGE'
  | 'DOCS_REJECTED';

/** Error normalizado de la comunicación con el `documents-service`. */
export class DocumentsServiceError extends Error {
  constructor(
    readonly code: DocumentsServiceErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'DocumentsServiceError';
  }
}

export interface StoredFile {
  fileId: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export interface UploadDocumentInput {
  buffer: Buffer;
  originalname: string;
  size: number;
  contentType: string;
}

export interface OpenedFile {
  stream: Readable;
  contentType: string;
  contentLength: number | null;
}

const logger = new Logger('DocumentsClient');

function resolveConfig(): { baseUrl: string; token: string } {
  const baseUrl = process.env['DOCUMENTS_SERVICE_URL'];
  const token = process.env['DOCUMENTS_SERVICE_TOKEN'];
  if (!baseUrl || !token) {
    logger.error(
      'DOCUMENTS_SERVICE_URL o DOCUMENTS_SERVICE_TOKEN no están definidos: el documents-service no es alcanzable.',
    );
    throw new DocumentsServiceError(
      'DOCS_NOT_CONFIGURED',
      'El almacenamiento de documentos no está configurado en este entorno.',
    );
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ''), token };
}

function resolveTimeoutMs(): number {
  const raw = Number(process.env['DOCUMENTS_SERVICE_TIMEOUT_MS'] ?? '30000');
  return Number.isFinite(raw) && raw > 0 ? raw : 30_000;
}

function mapStatus(status: number): DocumentsServiceErrorCode {
  if (status === 404) {
    return 'DOCS_NOT_FOUND';
  }
  if (status === 413) {
    return 'DOCS_PAYLOAD_TOO_LARGE';
  }
  if (status === 422) {
    return 'DOCS_REJECTED';
  }
  return 'DOCS_UNAVAILABLE';
}

async function request(
  path: string,
  init: RequestInit,
): Promise<Response> {
  const { baseUrl, token } = resolveConfig();
  const timeoutMs = resolveTimeoutMs();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = new Headers(init.headers);
    headers.set('X-Docs-Token', token);
    return await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    const aborted =
      error instanceof Error &&
      (error.name === 'AbortError' || error.name === 'TimeoutError');
    logger.error(
      aborted
        ? `documents-service no respondió en ${timeoutMs} ms (${path}).`
        : `Error al llamar a documents-service (${path}): ${String(error)}`,
    );
    throw new DocumentsServiceError(
      aborted ? 'DOCS_TIMEOUT' : 'DOCS_UNAVAILABLE',
      'El almacenamiento de documentos no está disponible en este momento.',
    );
  } finally {
    clearTimeout(timer);
  }
}

async function failFromResponse(
  response: Response,
  path: string,
): Promise<never> {
  const detail = await response.text().catch(() => '');
  logger.warn(
    `documents-service respondió ${response.status} en ${path}: ${detail.slice(0, 300)}`,
  );
  const code = mapStatus(response.status);
  throw new DocumentsServiceError(
    code,
    code === 'DOCS_REJECTED'
      ? 'El archivo fue rechazado por el antivirus.'
      : code === 'DOCS_PAYLOAD_TOO_LARGE'
        ? 'El archivo excede el tamaño máximo permitido.'
        : code === 'DOCS_NOT_FOUND'
          ? 'El archivo no existe.'
          : 'El almacenamiento de documentos no está disponible en este momento.',
    response.status,
  );
}

/** Sube un archivo y devuelve su identificador estable (`file_id`). */
export async function uploadDocumentFile(
  input: UploadDocumentInput,
): Promise<StoredFile> {
  const form = new FormData();
  form.append(
    'file',
    new Blob([input.buffer as unknown as BlobPart], {
      type: input.contentType,
    }),
    input.originalname,
  );

  const response = await request('/v1/files', {
    method: 'POST',
    body: form,
  });
  if (!response.ok) {
    await failFromResponse(response, '/v1/files');
  }
  return (await response.json()) as StoredFile;
}

/** Abre el archivo para hacer streaming hacia el cliente HTTP. */
export async function openDocumentFile(fileId: string): Promise<OpenedFile> {
  const path = `/v1/files/${encodeURIComponent(fileId)}`;
  const response = await request(path, { method: 'GET' });
  if (!response.ok) {
    await failFromResponse(response, path);
  }
  if (!response.body) {
    throw new DocumentsServiceError(
      'DOCS_UNAVAILABLE',
      'El almacenamiento de documentos devolvió una respuesta vacía.',
    );
  }

  const lengthHeader = response.headers.get('content-length');
  const parsedLength = lengthHeader ? Number(lengthHeader) : NaN;
  return {
    stream: Readable.fromWeb(
      response.body as unknown as import('node:stream/web').ReadableStream,
    ),
    contentType:
      response.headers.get('content-type') ?? 'application/octet-stream',
    contentLength:
      Number.isFinite(parsedLength) && parsedLength >= 0 ? parsedLength : null,
  };
}

/** Elimina el archivo. Un 404 se considera éxito (ya no existe). */
export async function deleteDocumentFile(fileId: string): Promise<void> {
  const path = `/v1/files/${encodeURIComponent(fileId)}`;
  const response = await request(path, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) {
    await failFromResponse(response, path);
  }
}
