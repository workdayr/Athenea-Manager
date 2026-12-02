# ADR 0008 — Archivos legacy y plan de retiro del volumen `uploads`

- **Estado:** aceptado (migración pendiente, F8 opcional)
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** transición de F3

## Contexto

Antes de F3 el backend guardaba los archivos en el volumen `uploads` y las
filas de `ProjectDocument`/`Decision_Report` no tenían `file_id`. Tras F3, los
archivos nuevos viven en `documents-service`, pero el backend todavía sirve las
filas antiguas desde `UPLOAD_DIR` (`/app/uploads`). Mantener dos caminos de
lectura indefinitely complica la operación y debilita el criterio de
persistencia propia.

## Decisión

Mantener el camino legacy **solo durante la transición** y planear su retiro:

1. Respaldar la base y el volumen con `docker/backup/backup.sh` antes de tocar
   nada.
2. Ejecutar un script idempotente
   (`backend/src/scripts/migrate-legacy-files.ts`) con `--dry-run` por defecto.
   El script lee cada fila con `file_id IS NULL` y `file_url` no nulo, sube el
   archivo con el cliente de `documents-service` (que aplica ClamAV) y guarda
   `file_id` y `mime_type`. No borra el original.
3. Revisar el resumen de migrados/omitidos/fallidos. El usuario decide qué
   hacer con archivos infectados o corruptos: migrar, marcar como no
   disponible o eliminar.
4. Cuando el conteo de filas legacy sea 0 en todos los entornos, eliminar la
   rama de lectura desde `UPLOAD_DIR`, quitar el volumen `uploads` y
   `UPLOAD_DIR` de Compose, regenerar contratos y actualizar este ADR y el
   CHANGELOG.

## Consecuencias

- Durante la transición conviven dos fuentes de archivos; hay que documentarlo
  y no asumir que todo está en `documents-service`.
- La migración es verificable y reversible mientras no se borren los
  originales.
- El retiro completo es la fase F8 (opcional) y cierra el punto que un
  evaluador puede cuestionar.
- Si no se ejecuta F8, la limitación queda declarada en
  `docs/SOA-EVIDENCIA.md`.
