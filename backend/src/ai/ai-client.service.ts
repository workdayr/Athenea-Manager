import { Injectable, Logger } from '@nestjs/common';

export type AiServiceErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_SERVICE_TIMEOUT'
  | 'AI_SERVICE_UNAVAILABLE';

/** Error normalizado de la comunicación con el `ai-service`. */
export class AiServiceError extends Error {
  constructor(
    readonly code: AiServiceErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AiServiceError';
  }
}

type HttpMethod = 'GET' | 'POST' | 'DELETE';

/**
 * Cliente HTTP único hacia `ai-service`.
 *
 * Centraliza URL, token, timeout y códigos de error para que el asistente y
 * el worker de indexación compartan el mismo contrato.
 */
@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);

  async post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>('DELETE', path);
  }

  async request<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
    const baseUrl = process.env['AI_SERVICE_URL'];
    const token = process.env['AI_SERVICE_TOKEN'];
    if (!baseUrl || !token) {
      this.logger.error(
        'AI_SERVICE_URL o AI_SERVICE_TOKEN no están definidos: el ai-service no es alcanzable.',
      );
      throw new AiServiceError(
        'AI_NOT_CONFIGURED',
        'El asistente no está configurado en este entorno.',
      );
    }

    const timeoutMs = resolveTimeoutMs();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          'X-AI-Token': token,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        this.logger.warn(
          `ai-service respondió ${response.status} en ${path}: ${detail.slice(0, 300)}`,
        );
        throw new AiServiceError(
          'AI_SERVICE_UNAVAILABLE',
          'El asistente no está disponible en este momento. Intenta de nuevo.',
          response.status,
        );
      }

      if (response.status === 204) {
        return undefined as T;
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof AiServiceError) {
        throw error;
      }
      const aborted =
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError');
      this.logger.error(
        aborted
          ? `ai-service no respondió en ${timeoutMs} ms (${path}).`
          : `Error al llamar a ai-service (${path}): ${String(error)}`,
      );
      throw new AiServiceError(
        aborted ? 'AI_SERVICE_TIMEOUT' : 'AI_SERVICE_UNAVAILABLE',
        aborted
          ? 'El asistente tardó demasiado en responder. Intenta de nuevo.'
          : 'El asistente no está disponible en este momento. Intenta de nuevo.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

function resolveTimeoutMs(): number {
  const raw = Number(process.env['AI_REQUEST_TIMEOUT_MS'] ?? '90000');
  return Number.isFinite(raw) && raw > 0 ? raw : 90_000;
}
