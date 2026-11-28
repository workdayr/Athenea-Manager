import { Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { AiClientService, AiServiceError } from '../ai/ai-client.service.js';
import { prisma } from '../db/prisma.js';
import type { AuthenticatedUser } from '../projects/session.guard.js';
import {
  AssistantAnswerGql,
  AssistantCitationGql,
  type AssistantQueryInput,
} from './assistant.model.js';

/** Respuesta cruda del microservicio `ai-service` (camelCase). */
interface AiCitation {
  id: string;
  projectId: number | null;
  documentId: string;
  documentTitle: string;
  documentType: string;
  section: string | null;
  page: number | null;
  excerpt: string;
}

interface AiAnswer {
  answer: string;
  grounded: boolean;
  refusalReason: string | null;
  citations: AiCitation[];
}

const MAX_QUESTION_LENGTH = 2000;
const MAX_HISTORY_MESSAGES = 6;

/**
 * F2-08 / RF-018: puente entre GraphQL y el microservicio RAG local.
 *
 * El backend es el unico que conoce el token del servicio y el unico que
 * calcula el alcance de autorizacion; el `ai-service` solo recibe ids de
 * proyecto ya validados y aplica el filtro en SQL.
 */
@Injectable()
export class AssistantService {
  constructor(private readonly ai: AiClientService) {}

  async ask(
    user: AuthenticatedUser,
    input: AssistantQueryInput,
  ): Promise<AssistantAnswerGql> {
    const question = input.question?.trim() ?? '';
    if (!question) {
      throw new GraphQLError('La pregunta no puede estar vacía.', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    if (question.length > MAX_QUESTION_LENGTH) {
      throw new GraphQLError(
        `La pregunta supera el máximo de ${MAX_QUESTION_LENGTH} caracteres.`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    }

    const projectIds = await this.authorizedProjectIds(user);
    let answer: AiAnswer;
    try {
      answer = await this.ai.post<AiAnswer>('/v1/query', {
        question,
        history: (input.history ?? [])
          .slice(-MAX_HISTORY_MESSAGES)
          .map((message) => ({
            role: message.role === 'assistant' ? 'assistant' : 'user',
            content: message.content.slice(0, 2000),
          })),
        scope: {
          userId: user.id,
          role: user.role,
          projectIds,
        },
        topK: input.topK,
      });
    } catch (error) {
      if (error instanceof AiServiceError) {
        throw new GraphQLError(error.message, {
          extensions: { code: error.code },
        });
      }
      throw error;
    }

    const result = new AssistantAnswerGql();
    result.id = `ans-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    result.content = answer.answer;
    result.grounded = Boolean(answer.grounded);
    result.refusalReason = answer.refusalReason ?? null;
    result.citations = (answer.citations ?? []).map((citation) => {
      const gql = new AssistantCitationGql();
      gql.id = citation.id;
      gql.projectId = citation.projectId ?? null;
      gql.documentId = citation.documentId;
      gql.documentTitle = citation.documentTitle;
      gql.documentType = citation.documentType;
      gql.section = citation.section ?? null;
      gql.page = citation.page ?? null;
      gql.excerpt = citation.excerpt;
      return gql;
    });
    result.createdAt = new Date();
    return result;
  }

  /**
   * Proyectos sobre los que el usuario puede recibir contexto.
   *
   * Fail-closed: solo proyectos donde figura como miembro. Los fragmentos
   * `team` exigen pertenencia al proyecto; los `shared` también llegan a
   * Coordinación, Comité y Administración por `role_access` en el ai-service.
   */
  private async authorizedProjectIds(
    user: AuthenticatedUser,
  ): Promise<number[]> {
    const memberships = await prisma.project_User.findMany({
      where: { user_id: user.id },
      select: { project_id: true },
    });
    return Array.from(
      new Set(
        memberships.map(
          (row: { project_id: number }) => row.project_id,
        ),
      ),
    );
  }
}
