import { GraphQLError } from 'graphql';
import { ROLES } from '../auth/roles.constants.js';
import { prisma } from '../db/prisma.js';
import {
  confidentialProjectFilter,
  draftProjectFilter,
} from '../projects/project-visibility.policy.js';
import type { AuthenticatedUser } from '../projects/session.guard.js';
import type { ProjectStatusGql } from '../projects/projects.model.js';
import { canReviewDocument } from './document-review.policy.js';
import type { DocumentReviewStatusGql } from './documents.model.js';
import type { EthicsReviewItemGql } from './ethics-review.model.js';

/**
 * F1-11 / BR-006: proyectos con investigacion sensible que estan en la
 * etapa de revision. El Comite de Etica necesita verlos para validar la
 * aprobacion de etica antes de que el Comite de Evaluacion pueda aprobar.
 */
const ETHICS_REVIEW_STATUSES = ['Proposed', 'Under_Review'] as const;

const ETHICS_REVIEWER_ROLES: readonly string[] = [
  ROLES.ADMINISTRATOR,
  ROLES.COORDINATOR,
  ROLES.ETHICS_COMMITTEE,
];

function assertEthicsReviewer(user: AuthenticatedUser): void {
  if (!ETHICS_REVIEWER_ROLES.includes(user.role)) {
    throw new GraphQLError(
      'Solo la Administracion, la Coordinacion o el Comite de Etica pueden consultar la cola de etica.',
      { extensions: { code: 'FORBIDDEN', field: null } },
    );
  }
}

export async function ethicsReviewQueue(
  viewer: AuthenticatedUser,
): Promise<EthicsReviewItemGql[]> {
  assertEthicsReviewer(viewer);

  const visibilityFilters = [
    confidentialProjectFilter(viewer),
    draftProjectFilter(viewer),
  ].filter((filter) => filter !== null);

  const rows = await prisma.project.findMany({
    where: {
      AND: [
        {
          OR: [
            { research_involves_humans: true },
            { research_involves_animals: true },
            { uses_sensitive_data: true },
          ],
        },
        { status: { in: [...ETHICS_REVIEW_STATUSES] } },
        ...visibilityFilters,
      ],
    },
    orderBy: { project_id: 'desc' },
    include: {
      projectUsers: {
        where: { project_role: 'Principal_Investigator' },
        select: { user: { select: { name: true } } },
      },
      documents: {
        where: { doc_type: 'ethics_approval' },
        orderBy: { uploaded_at: 'desc' },
        take: 1,
        select: {
          document_id: true,
          review_status: true,
          file_name: true,
          uploaded_at: true,
        },
      },
    },
  });

  return rows.map((row) => {
    const ethicsDocument = row.documents[0] ?? null;
    return {
      projectId: row.project_id,
      title: row.title,
      status: row.status as unknown as ProjectStatusGql,
      piName: row.projectUsers[0]?.user.name ?? null,
      researchInvolvesHumans: row.research_involves_humans,
      researchInvolvesAnimals: row.research_involves_animals,
      usesSensitiveData: row.uses_sensitive_data,
      ethicsDocumentId: ethicsDocument?.document_id ?? null,
      ethicsReviewStatus:
        (ethicsDocument?.review_status as unknown as DocumentReviewStatusGql) ??
        null,
      ethicsFileName: ethicsDocument?.file_name ?? null,
      ethicsUploadedAt: ethicsDocument?.uploaded_at ?? null,
      canReview:
        ethicsDocument !== null &&
        canReviewDocument(viewer.role, 'ethics_approval'),
    };
  });
}
