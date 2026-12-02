# ADR 0005 — Ingesta por push con outbox transaccional

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** F1 del plan SOA

## Contexto

El `ai-service` leía las tablas `"Document"` y `"ProjectDocument"` del backend
para indexar el corpus. Además de romper el aislamiento de persistencia, la
indexación dependía de un `sync` periódico y de conocer el esquema interno del
monolito.

## Decisión

El backend escribe un trabajo `Ai_Index_Job` en su propia base, en la misma
transacción que el cambio de negocio (alta, edición o borrado del documento).
Un worker (`AiIndexWorker`) lo publica contra `POST /v1/index` del
`ai-service` con reintentos y backoff.

Cuando el trabajo incluye un PDF de proyecto, el backend pasa una
`contentUrl` interna; el `ai-service` descarga el archivo con `X-AI-Token`
desde el endpoint
`GET /v1/internal/ai/documents/project_document/:id/content`. El
`ai-service` no lee tablas ni volúmenes del backend. Para borrados, el worker
llama a `DELETE /v1/index/{sourceType}/{sourceId}`.

La consistencia es **eventual**: si el `ai-service` está caído, el cambio de
negocio no se revierte y el trabajo se reintenta.

## Consecuencias

- Se eliminan las consultas cruzadas y el `sync` que leía `ProjectDocument`.
- El RAG puede estar temporalmente desactualizado; es aceptable para el caso de
  uso y queda cubierto por reintentos.
- Hay que monitorear la outbox (`Pending`, `Failed`, intentos) y purgar
  trabajos antiguos.
- Solo se indexan PDFs; imágenes y hojas de cálculo se omiten y se purgan del
  índice.
