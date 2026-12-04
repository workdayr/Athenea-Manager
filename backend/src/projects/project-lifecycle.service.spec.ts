import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    project: { findUnique: vi.fn() },
    proposal_Evaluation: { findMany: vi.fn() },
  },
}));

vi.mock('../db/prisma.js', () => ({ prisma: prismaMock }));

import { ROLES } from '../auth/roles.constants.js';
import { ProjectLifecycleService } from './project-lifecycle.service.js';

function user(id: string, role: string) {
  return { id, email: `${id}@unipolidgo.edu.mx`, name: id, role };
}

function projectRow(input: {
  status: string;
  isReadOnly?: boolean;
  isConfidential?: boolean;
  members?: Array<{ user_id: string; project_role: string }>;
}) {
  return {
    project_id: 10,
    title: 'Proyecto',
    status: input.status,
    is_read_only: input.isReadOnly ?? false,
    is_confidential: input.isConfidential ?? false,
    projectUsers: input.members ?? [],
  };
}

describe('ProjectLifecycleService.availableTransitions (F1-02)', () => {
  let service: ProjectLifecycleService;

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.proposal_Evaluation.findMany.mockResolvedValue([]);
    service = new ProjectLifecycleService();
  });

  it('no ofrece transiciones en un proyecto archivado', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({ status: 'Completed', isReadOnly: true }),
    );

    const result = await service.availableTransitions(
      user('admin-1', ROLES.ADMINISTRATOR),
      10,
    );

    expect(result).toEqual([]);
    expect(prismaMock.proposal_Evaluation.findMany).not.toHaveBeenCalled();
  });

  it('oculta el borrador a un administrador que no pertenece al equipo', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({ status: 'Draft' }),
    );

    await expect(
      service.availableTransitions(
        user('admin-1', ROLES.ADMINISTRATOR),
        10,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('el PI del equipo puede enviar su borrador a revision', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({
        status: 'Draft',
        members: [
          { user_id: 'pi-1', project_role: 'Principal_Investigator' },
        ],
      }),
    );

    const result = await service.availableTransitions(
      user('pi-1', ROLES.PRINCIPAL_INVESTIGATOR),
      10,
    );

    expect(result).toEqual([
      { toStatus: 'Proposed', requiresJustification: false },
    ]);
  });

  it('el comite solo ve Aprobar/Rechazar con decision formal registrada', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({ status: 'Under_Review' }),
    );

    const withoutDecision = await service.availableTransitions(
      user('committee-1', ROLES.COMMITTEE),
      10,
    );
    expect(withoutDecision.map((item) => item.toStatus)).toEqual([
      'Under_Review',
    ]);

    prismaMock.proposal_Evaluation.findMany.mockResolvedValue([
      { decision: 'Approved' },
    ]);
    const withDecision = await service.availableTransitions(
      user('committee-1', ROLES.COMMITTEE),
      10,
    );
    expect(withDecision.map((item) => item.toStatus)).toEqual([
      'Approved',
      'Under_Review',
    ]);
  });

  it('un PI ajeno al proyecto no tiene acceso', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({ status: 'Active' }),
    );

    await expect(
      service.availableTransitions(
        user('pi-2', ROLES.PRINCIPAL_INVESTIGATOR),
        10,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('un miembro que no es PI del proyecto no recibe transiciones de PI', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({
        status: 'Active',
        members: [{ user_id: 'pi-2', project_role: 'Assistant' }],
      }),
    );

    const result = await service.availableTransitions(
      user('pi-2', ROLES.PRINCIPAL_INVESTIGATOR),
      10,
    );

    expect(result).toEqual([]);
  });

  it('la coordinacion puede activar un proyecto aprobado', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({ status: 'Approved' }),
    );

    const result = await service.availableTransitions(
      user('coord-1', ROLES.COORDINATOR),
      10,
    );

    expect(result).toEqual([
      { toStatus: 'Active', requiresJustification: false },
    ]);
  });

  it('marca la justificacion obligatoria al suspender', async () => {
    prismaMock.project.findUnique.mockResolvedValue(
      projectRow({ status: 'Active' }),
    );

    const result = await service.availableTransitions(
      user('coord-1', ROLES.COORDINATOR),
      10,
    );

    expect(result).toEqual([
      { toStatus: 'Suspended', requiresJustification: true },
    ]);
  });
});
