import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/prisma.js', () => ({
  prisma: {
    ai_Index_Job: {
      findMany: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
    },
    projectDocument: {
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '../db/prisma.js';
import { AiClientService, AiServiceError } from './ai-client.service.js';
import { AiIndexService } from './ai-index.service.js';

const job = {
  id: 1,
  source_type: 'project_document',
  source_id: '7',
  operation: 'UPSERT' as const,
  attempts: 0,
};

const document = {
  document_id: 7,
  project_id: 3,
  doc_type: 'methodology',
  visibility: 'Team_only',
  file_name: 'metodologia.pdf',
  mime_type: 'application/pdf',
};

function buildService(client: Partial<AiClientService>) {
  return new AiIndexService(client as AiClientService);
}

beforeEach(() => {
  vi.resetAllMocks();
  process.env['AI_CONTENT_BASE_URL'] = 'http://api:3001';
  process.env['AI_INDEX_MAX_ATTEMPTS'] = '3';
  (prisma.ai_Index_Job.findMany as any).mockResolvedValue([job]);
  (prisma.ai_Index_Job.delete as any).mockResolvedValue({});
  (prisma.ai_Index_Job.update as any).mockResolvedValue({});
  (prisma.projectDocument.findUnique as any).mockResolvedValue(document);
});

afterEach(() => {
  delete process.env['AI_CONTENT_BASE_URL'];
  delete process.env['AI_INDEX_MAX_ATTEMPTS'];
});

describe('AiIndexService.processPending (F2-08 / SOA)', () => {
  it('publica un documento de proyecto con contentUrl y borra el trabajo', async () => {
    const post = vi.fn().mockResolvedValue({ chunks: 4 });
    const service = buildService({ post, delete: vi.fn() });

    const summary = await service.processPending();

    expect(post).toHaveBeenCalledWith('/v1/index', {
      sourceType: 'project_document',
      sourceId: '7',
      projectId: 3,
      title: 'metodologia.pdf',
      documentType: 'Metodología',
      visibility: 'team',
      roleAccess: [],
      contentUrl:
        'http://api:3001/v1/internal/ai/documents/project_document/7/content',
    });
    expect(prisma.ai_Index_Job.delete).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(summary.indexed).toBe(1);
    expect(summary.scanned).toBe(1);
  });

  it('marca como compartido con administración cuando cambia la visibilidad', async () => {
    (prisma.projectDocument.findUnique as any).mockResolvedValue({
      ...document,
      visibility: 'Shared_with_administration',
    });
    const post = vi.fn().mockResolvedValue({ chunks: 1 });
    const service = buildService({ post, delete: vi.fn() });

    await service.processPending();

    expect(post).toHaveBeenCalledWith(
      '/v1/index',
      expect.objectContaining({
        visibility: 'shared',
        roleAccess: [
          'COORDINATOR',
          'ADMINISTRATOR',
          'COMMITTEE',
          'ETHICS_COMMITTEE',
        ],
      }),
    );
  });

  it('elimina los fragmentos cuando la operación es DELETE', async () => {
    (prisma.ai_Index_Job.findMany as any).mockResolvedValue([
      { ...job, operation: 'DELETE' },
    ]);
    const remove = vi.fn().mockResolvedValue({ deleted: 3 });
    const service = buildService({ post: vi.fn(), delete: remove });

    const summary = await service.processPending();

    expect(remove).toHaveBeenCalledWith('/v1/index/project_document/7');
    expect(prisma.projectDocument.findUnique).not.toHaveBeenCalled();
    expect(prisma.ai_Index_Job.delete).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(summary.deleted).toBe(1);
  });

  it('purga la fuente si la fila de negocio ya no existe', async () => {
    (prisma.projectDocument.findUnique as any).mockResolvedValue(null);
    const remove = vi.fn().mockResolvedValue({ deleted: 0 });
    const service = buildService({ post: vi.fn(), delete: remove });

    const summary = await service.processPending();

    expect(remove).toHaveBeenCalledWith('/v1/index/project_document/7');
    expect(prisma.ai_Index_Job.delete).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(summary.deleted).toBe(1);
  });

  it('omite y purga los documentos que no son PDF', async () => {
    (prisma.projectDocument.findUnique as any).mockResolvedValue({
      ...document,
      file_name: 'foto.png',
      mime_type: 'image/png',
    });
    const post = vi.fn();
    const remove = vi.fn().mockResolvedValue({ deleted: 1 });
    const service = buildService({ post, delete: remove });

    const summary = await service.processPending();

    expect(post).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('/v1/index/project_document/7');
    expect(summary.deleted).toBe(1);
  });

  it('programa un reintento con backoff si el ai-service falla', async () => {
    const post = vi
      .fn()
      .mockRejectedValue(
        new AiServiceError('AI_SERVICE_UNAVAILABLE', 'caído', 503),
      );
    const service = buildService({ post, delete: vi.fn() });

    const summary = await service.processPending();

    expect(prisma.ai_Index_Job.delete).not.toHaveBeenCalled();
    expect(prisma.ai_Index_Job.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({
        attempts: 1,
        status: 'Pending',
        last_error: 'caído',
      }),
    });
    expect(summary.retrying).toBe(1);
    expect(summary.failed).toBe(0);
  });

  it('marca el trabajo como fallido al agotar los intentos', async () => {
    (prisma.ai_Index_Job.findMany as any).mockResolvedValue([
      { ...job, attempts: 2 },
    ]);
    const post = vi
      .fn()
      .mockRejectedValue(new AiServiceError('AI_SERVICE_TIMEOUT', 'timeout'));
    const service = buildService({ post, delete: vi.fn() });

    const summary = await service.processPending();

    expect(prisma.ai_Index_Job.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({ attempts: 3, status: 'Failed' }),
    });
    expect(summary.failed).toBe(1);
    expect(summary.retrying).toBe(0);
  });
});
