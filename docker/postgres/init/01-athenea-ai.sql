-- F2-08 / SOA: base de datos PROPIA del ai-service.
--
-- Solo se ejecuta la primera vez que se inicializa el volumen `pgdata`.
-- En produccion (Neon) se crea un proyecto/base separados y se apunta
-- AI_DATABASE_URL alli; el backend nunca usa este rol ni esta base.
--
-- El rol y la contrasena son de desarrollo local. Cambiar en produccion.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_user') THEN
    CREATE ROLE ai_user LOGIN PASSWORD 'ai_dev_password';
  END IF;
END
$$;

SELECT 'CREATE DATABASE athenea_ai OWNER ai_user'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'athenea_ai')
\gexec

\connect athenea_ai

CREATE EXTENSION IF NOT EXISTS vector;
GRANT ALL ON SCHEMA public TO ai_user;
