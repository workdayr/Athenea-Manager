/**
 * F2-08 / SOA: configuración de la outbox de indexación RAG.
 */

export const AI_INDEX_INTERVAL_MS = 5_000;
export const AI_INDEX_INITIAL_DELAY_MS = 3_000;
export const AI_INDEX_BATCH_SIZE = 20;
export const AI_INDEX_MAX_ATTEMPTS = 5;
export const AI_INDEX_BACKOFF_BASE_MS = 30_000;
export const AI_INDEX_BACKOFF_MAX_MS = 30 * 60 * 1000;

/** Roles institucionales que pueden leer documentos compartidos. */
export const AI_ADMIN_ROLES = [
  'COORDINATOR',
  'ADMINISTRATOR',
  'COMMITTEE',
] as const;

/** Etiquetas legibles para las citas del asistente. */
export const AI_DOC_TYPE_LABELS: Record<string, string> = {
  hypothesis: 'Hipótesis',
  abstract: 'Resumen',
  methodology: 'Metodología',
  rationale: 'Justificación',
  results: 'Informe de resultados',
  ethics_approval: 'Aprobación de ética',
  evidence: 'Evidencia',
};

function positiveInteger(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.trunc(parsed);
}

export function resolveAiIndexIntervalMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return Math.max(
    1_000,
    positiveInteger(env['AI_INDEX_INTERVAL_MS'], AI_INDEX_INTERVAL_MS),
  );
}

export function resolveAiIndexMaxAttempts(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return Math.max(
    1,
    positiveInteger(env['AI_INDEX_MAX_ATTEMPTS'], AI_INDEX_MAX_ATTEMPTS),
  );
}

/**
 * Base URL que el `ai-service` usará para descargar el contenido.
 * - ai-service nativo + backend en Compose: `http://localhost:3005`
 * - ambos en Compose: `http://api:3001`
 * - desarrollo nativo completo: `http://localhost:3001`
 */
export function resolveAiContentBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const raw = env['AI_CONTENT_BASE_URL']?.trim() || 'http://localhost:3001';
  return raw.replace(/\/+$/, '');
}
