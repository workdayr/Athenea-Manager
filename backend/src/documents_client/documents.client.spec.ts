import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteDocumentFile,
  DocumentsServiceError,
  openDocumentFile,
  uploadDocumentFile,
} from './documents.client.js';

const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vi.stubEnv('DOCUMENTS_SERVICE_URL', 'http://documents:8020');
  vi.stubEnv('DOCUMENTS_SERVICE_TOKEN', 'secreto');
});

afterEach(() => {
  vi.unstubAllEnvs();
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('documents.client (F3)', () => {
  it('falla con DOCS_NOT_CONFIGURED si falta la URL o el token', async () => {
    vi.stubEnv('DOCUMENTS_SERVICE_URL', '');
    await expect(
      uploadDocumentFile({
        buffer: Buffer.from('x'),
        originalname: 'x.pdf',
        size: 1,
        contentType: 'application/pdf',
      }),
    ).rejects.toMatchObject({ code: 'DOCS_NOT_CONFIGURED' });
  });

  it('sube el archivo como multipart con X-Docs-Token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        fileId: '11111111-1111-4111-8111-111111111111',
        originalName: 'evidencia.pdf',
        contentType: 'application/pdf',
        sizeBytes: 4,
        sha256: 'abc',
      }, 201),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const stored = await uploadDocumentFile({
      buffer: Buffer.from('%PDF'),
      originalname: 'evidencia.pdf',
      size: 4,
      contentType: 'application/pdf',
    });

    expect(stored.fileId).toBe('11111111-1111-4111-8111-111111111111');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://documents:8020/v1/files');
    expect(init.method).toBe('POST');
    expect((init.headers as Headers).get('X-Docs-Token')).toBe('secreto');
    expect(init.body).toBeInstanceOf(FormData);
  });

  it('traduce un 422 a DOCS_REJECTED', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(new Response('malware', { status: 422 })) as typeof fetch;

    await expect(
      uploadDocumentFile({
        buffer: Buffer.from('x'),
        originalname: 'x.pdf',
        size: 1,
        contentType: 'application/pdf',
      }),
    ).rejects.toMatchObject({
      code: 'DOCS_REJECTED',
      status: 422,
    });
  });

  it('abre el archivo con su longitud y tipo', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': '3',
        },
      }),
    ) as typeof fetch;

    const opened = await openDocumentFile(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(opened.contentType).toBe('application/pdf');
    expect(opened.contentLength).toBe(3);
    expect(opened.stream).toBeDefined();
  });

  it('un 404 al borrar se considera éxito', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 404 })) as typeof fetch;

    await expect(
      deleteDocumentFile('11111111-1111-4111-8111-111111111111'),
    ).resolves.toBeUndefined();
  });

  it('propaga DOCS_NOT_FOUND al descargar un archivo inexistente', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 404 })) as typeof fetch;

    await expect(
      openDocumentFile('11111111-1111-4111-8111-111111111111'),
    ).rejects.toBeInstanceOf(DocumentsServiceError);
  });
});
