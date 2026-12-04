import { describe, expect, it } from 'vitest';
import { ROLES } from '../auth/roles.constants.js';
import {
  canViewConfidentialProject,
  canViewDraftProject,
  confidentialProjectFilter,
  draftProjectFilter,
} from './project-visibility.policy.js';

const coordinator = { id: 'u-coord', role: ROLES.COORDINATOR };
const administrator = { id: 'u-admin', role: ROLES.ADMINISTRATOR };
const pi = { id: 'u-pi', role: ROLES.PRINCIPAL_INVESTIGATOR };

describe('project-visibility.policy (BR-007)', () => {
  it('solo el equipo y los administradores ven un proyecto confidencial', () => {
    expect(canViewConfidentialProject(administrator, false)).toBe(true);
    expect(canViewConfidentialProject(pi, true)).toBe(true);
    expect(canViewConfidentialProject(coordinator, false)).toBe(false);
    expect(canViewConfidentialProject(pi, false)).toBe(false);
  });

  it('no filtra nada para el administrador general', () => {
    expect(confidentialProjectFilter(administrator)).toBeNull();
  });

  it('filtra confidenciales ajenos en los listados institucionales', () => {
    expect(confidentialProjectFilter(coordinator)).toEqual({
      OR: [
        { is_confidential: false },
        { projectUsers: { some: { user_id: coordinator.id } } },
      ],
    });
  });

  it('solo el equipo ve un borrador; el administrador general no', () => {
    expect(canViewDraftProject(administrator, false)).toBe(false);
    expect(canViewDraftProject(administrator, true)).toBe(true);
    expect(canViewDraftProject(pi, true)).toBe(true);
    expect(canViewDraftProject(coordinator, false)).toBe(true);
  });

  it('oculta borradores ajenos solo al administrador general', () => {
    expect(draftProjectFilter(administrator)).toEqual({
      OR: [
        { status: { not: 'Draft' } },
        { projectUsers: { some: { user_id: administrator.id } } },
      ],
    });
    expect(draftProjectFilter(coordinator)).toBeNull();
    expect(draftProjectFilter(pi)).toBeNull();
  });
});
