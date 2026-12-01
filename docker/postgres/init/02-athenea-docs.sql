-- F3 / SOA: base de datos PROPIA del documents-service.
--
-- Solo se ejecuta la primera vez que se inicializa el volumen `pgdata`.
-- En produccion se crea una base/rol separados y se apunta DOCS_DATABASE_URL
-- alli; el backend nunca usa este rol ni esta base.
--
-- El rol y la contrasena son de desarrollo local. Cambiar en produccion.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'docs_user') THEN
    CREATE ROLE docs_user LOGIN PASSWORD 'docs_dev_password';
  END IF;
END
$$;

SELECT 'CREATE DATABASE athenea_docs OWNER docs_user'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'athenea_docs')
\gexec

\connect athenea_docs

GRANT ALL ON SCHEMA public TO docs_user;
