import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { ROLES } from '../auth/roles.constants.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CurrentUser } from '../projects/current-user.decorator.js';
import {
  SessionGuard,
  type AuthenticatedUser,
} from '../projects/session.guard.js';
import { EthicsReviewItemGql } from './ethics-review.model.js';
import { ethicsReviewQueue } from './ethics-review.service.js';

/**
 * F1-11 / BR-006: cola de proyectos que requieren revision de etica.
 * El Comite de Etica la usa para localizar el expediente y aprobar o
 * rechazar el documento `ethics_approval`.
 */
@Resolver(() => EthicsReviewItemGql)
@UseGuards(SessionGuard, RolesGuard)
export class EthicsReviewResolver {
  @Query(() => [EthicsReviewItemGql])
  @Roles(ROLES.ADMINISTRATOR, ROLES.COORDINATOR, ROLES.ETHICS_COMMITTEE)
  async ethicsReviewQueue(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<EthicsReviewItemGql[]> {
    return ethicsReviewQueue(user);
  }
}
