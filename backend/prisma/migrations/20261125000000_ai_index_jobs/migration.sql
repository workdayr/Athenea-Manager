-- F2-08 / SOA: outbox de indexación para el ai-service.
--
-- El backend escribe el trabajo en la misma transacción que el cambio de
-- negocio (crear/editar/borrar un documento). Un worker lo publica por HTTP
-- contra `POST /v1/index` o `DELETE /v1/index/{sourceType}/{sourceId}`.
--
-- Idempotente: las migraciones DDL contra el pooler de Neon pueden fallar a
-- mitad de camino y reejecutarse.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'AiIndexOperation'
  ) THEN
    CREATE TYPE "AiIndexOperation" AS ENUM ('UPSERT', 'DELETE');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'AiIndexStatus'
  ) THEN
    CREATE TYPE "AiIndexStatus" AS ENUM ('Pending', 'Processing', 'Failed');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "Ai_Index_Job" (
  "id"             SERIAL NOT NULL,
  "source_type"    VARCHAR(50) NOT NULL,
  "source_id"      VARCHAR(100) NOT NULL,
  "operation"      "AiIndexOperation" NOT NULL,
  "status"         "AiIndexStatus" NOT NULL DEFAULT 'Pending',
  "attempts"       INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_error"     TEXT,
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Ai_Index_Job_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Ai_Index_Job_source_type_source_id_key"
  ON "Ai_Index_Job"("source_type", "source_id");

CREATE INDEX IF NOT EXISTS "Ai_Index_Job_status_next_attempt_at_idx"
  ON "Ai_Index_Job"("status", "next_attempt_at");
