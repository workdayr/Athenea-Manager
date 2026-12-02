# ADR 0003 — Contratos versionados y contrato de error común

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** F4 del plan SOA

## Contexto

Cada servicio exponía rutas y errores con formatos distintos. El backend tenía
REST sin prefijo de versión, GraphQL sin una regla explícita de evolución y los
servicios FastAPI devolvían errores propios. Sin contratos versionados, el
evaluador no podía comprobar la interfaz ni detectar cambios incompatibles.

## Decisión

- Todo el REST del backend vive bajo `/v1`; `health` y `graphql` quedan en
  rutas fijas. El BFF de Next reescribe `/api/*` hacia `/v1/*`.
- Los tres servicios REST responden con el mismo cuerpo de error:
  `{ code, message, field, requestId }`. `requestId` coincide con
  `X-Request-Id`, que se propaga desde Caddy o se genera en el servicio.
- GraphQL evoluciona de forma aditiva y conserva el código en
  `errors[].extensions.code`.
- Los contratos se versionan en `docs/api/` (`backend.graphql`,
  `backend.openapi.json`, `ai-service.openapi.json`,
  `documents-service.openapi.json`) y se regeneran con los exportadores.
- El job `contracts` de CI falla si `docs/api/` cambia después de exportar.
- La seguridad se declara en los contratos: `bearer` en el backend y
  `APIKeyHeader` (`X-AI-Token`, `X-Docs-Token`) en los servicios internos.

## Consecuencias

- Un cambio incompatible obliga a publicar `/v2` y mantener `/v1` durante una
  ventana de deprecación.
- Los clientes pueden usar `code` y `requestId` sin depender del texto del
  mensaje, y los logs se correlacionan entre gateway y servicios.
- La deriva de contratos se detecta en CI, no en producción.
- El detalle operativo está en `docs/api/README.md`.
