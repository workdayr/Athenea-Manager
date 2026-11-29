-- F3 / SOA: los binarios pasan a documents-service.
--
-- `ProjectDocument.file_id` y `Decision_Report.file_id` referencian el UUID
-- de la tabla `documents` del documents-service (otra base de datos, por lo
-- que no hay FK). `file_url` y `file_path` quedan nullable para las filas
-- legacy que aún se sirven desde el volumen `uploads` del backend.

ALTER TABLE "ProjectDocument" ALTER COLUMN "file_url" DROP NOT NULL;
ALTER TABLE "ProjectDocument" ADD COLUMN "file_id" UUID;
ALTER TABLE "ProjectDocument" ADD COLUMN "mime_type" TEXT;

CREATE UNIQUE INDEX "ProjectDocument_file_id_key"
  ON "ProjectDocument"("file_id");

ALTER TABLE "Decision_Report" ADD COLUMN "file_id" UUID;

CREATE UNIQUE INDEX "Decision_Report_file_id_key"
  ON "Decision_Report"("file_id");
