# ADR 0002 — `documents-service` como servicio de archivos y antivirus

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** F3 del plan SOA

## Contexto

Antes de F3 el backend NestJS escribía los archivos en el volumen `uploads` y
hablaba directamente con clamd. Eso concentraba en un solo proceso el dominio,
el almacenamiento de binarios y el antivirus, y mantenía una única base de
datos para todo. El informe SOA lo señaló como “un solo servicio de dominio”.

## Decisión

`documents-service` es un servicio FastAPI independiente, dueño de:

- la base `athenea_docs` y el rol `docs_user`;
- el volumen `documents_data`;
- el antivirus clamd por protocolo INSTREAM, con comportamiento *fail closed*;
- los endpoints `POST/GET/DELETE /v1/files`, autenticados con `X-Docs-Token`.

El backend conserva la metadata de dominio (`ProjectDocument`,
`Decision_Report`), guarda el `file_id` que devuelve el servicio y hace de
proxy para las descargas y para el contenido que consume el RAG. El backend
nunca escribe en `athenea_docs` ni en `documents_data`, y el servicio nunca lee
tablas del backend.

## Consecuencias

- El backend deja de depender de clamd y de escribir binarios; gana aislamiento
  de almacenamiento y de credenciales.
- Una caída de `documents-service` bloquea las subidas (fail closed), pero no
  corrompe la metadata de dominio.
- Las filas anteriores a F3 sin `file_id` se siguen sirviendo desde el volumen
  `uploads` hasta completar la migración (ver ADR 0008).
- El contrato OpenAPI y el job `contracts` cubren este servicio; cualquier
  cambio incompatible exige `/v2`.
