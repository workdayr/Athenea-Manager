import { Field, GraphQLISODateTime, Int, ObjectType } from '@nestjs/graphql';
import { ProjectStatusGql } from '../projects/projects.model.js';
import { DocumentReviewStatusGql } from './documents.model.js';

/**
 * F1-11 / BR-006: fila de la cola de revision del Comite de Etica.
 * Agrupa el proyecto, sus banderas de investigacion sensible y el estado
 * del documento `ethics_approval` mas reciente.
 */
@ObjectType()
export class EthicsReviewItemGql {
  @Field(() => Int)
  projectId!: number;

  @Field()
  title!: string;

  @Field(() => ProjectStatusGql)
  status!: ProjectStatusGql;

  @Field(() => String, { nullable: true })
  piName!: string | null;

  @Field()
  researchInvolvesHumans!: boolean;

  @Field()
  researchInvolvesAnimals!: boolean;

  @Field()
  usesSensitiveData!: boolean;

  @Field(() => Int, { nullable: true })
  ethicsDocumentId!: number | null;

  @Field(() => DocumentReviewStatusGql, { nullable: true })
  ethicsReviewStatus!: DocumentReviewStatusGql | null;

  @Field(() => String, { nullable: true })
  ethicsFileName!: string | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  ethicsUploadedAt!: Date | null;

  /** El visor puede aprobar/rechazar la aprobacion de etica. */
  @Field()
  canReview!: boolean;
}
