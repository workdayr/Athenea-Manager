import { gql } from '@apollo/client';
import { getApolloClient } from './apollo-client';
import type { DocumentReviewStatus } from './documents';

/**
 * F1-11 / BR-006: cola de revision del Comite de Etica.
 * Reutiliza el transporte GraphQL (`/api/graphql`) de `apollo-client`.
 */

export interface EthicsReviewItem {
  projectId: number;
  title: string;
  status: string;
  piName: string | null;
  researchInvolvesHumans: boolean;
  researchInvolvesAnimals: boolean;
  usesSensitiveData: boolean;
  ethicsDocumentId: number | null;
  ethicsReviewStatus: DocumentReviewStatus | null;
  ethicsFileName: string | null;
  ethicsUploadedAt: string | null;
  canReview: boolean;
}

export const ETHICS_REVIEW_QUEUE_QUERY = gql`
  query EthicsReviewQueue {
    ethicsReviewQueue {
      projectId
      title
      status
      piName
      researchInvolvesHumans
      researchInvolvesAnimals
      usesSensitiveData
      ethicsDocumentId
      ethicsReviewStatus
      ethicsFileName
      ethicsUploadedAt
      canReview
    }
  }
`;

export async function fetchEthicsReviewQueue(): Promise<EthicsReviewItem[]> {
  const result = await getApolloClient().query<{
    ethicsReviewQueue: EthicsReviewItem[];
  }>({
    query: ETHICS_REVIEW_QUEUE_QUERY,
    fetchPolicy: 'network-only',
  });
  return result.data?.ethicsReviewQueue ?? [];
}

/** Etiquetas de las banderas de investigacion sensible. */
export function ethicsFlags(item: EthicsReviewItem): string[] {
  const flags: string[] = [];
  if (item.researchInvolvesHumans) {
    flags.push('Seres humanos');
  }
  if (item.researchInvolvesAnimals) {
    flags.push('Animales');
  }
  if (item.usesSensitiveData) {
    flags.push('Datos sensibles');
  }
  return flags;
}
