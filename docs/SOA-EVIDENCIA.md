# Matriz de evidencia SOA — Athenea Manager

- **Rama:** `fix/soa`
- **Fecha:** 2026-12-01
- **Origen:** informe externo `Athenea-Manager.pdf` y [ADR 0001](adr/0001-objetivo-soa.md)
- **Comando principal:** `bash scripts/verify-soa.sh --static`

Esta matriz relaciona cada criterio del informe con evidencia verificable del
repositorio. Los IDs `S*`, `C*`, `T*` y `L*` corresponden a las comprobaciones de
[`scripts/verify-soa.sh`](../scripts/verify-soa.sh).

## Criterios SOA

| # | Criterio | Estado | Evidencia | ID |
| --- | --- | --- | --- | --- |
| 1 | Servicios independientes y desplegables | Cumple | `docker-compose.yml:13,39,92,127,164`; `backend/Dockerfile`, `frontend/Dockerfile`, `ai-service/Dockerfile`, `documents-service/Dockerfile`; arranque con `docker compose up -d --build`. | S3, L1 |
| 2 | Persistencia propia por servicio | Cumple | `ai-service/app/config.py:19` (`ai_database_url`); `documents-service/app/config.py:21` (`docs_database_url`); `docker/postgres/init/01-athenea-ai.sql` y `02-athenea-docs.sql` crean `athenea_ai`/`athenea_docs` con roles propios. | S2, S9 |
| 3 | Ningún servicio lee tablas de otro | Cumple | `ai-service/app` no contiene `"Document"` ni `"ProjectDocument"`; `documents-service` solo usa `athenea_docs`; el backend referencia archivos por `file_id`. | S1 |
| 4 | Punto de entrada único y puertos no publicados | Cumple | `docker/caddy/Caddyfile:13` enruta a `web:3000`; `docker-compose.yml:17` es el único bloque `ports:` (Caddy). | S4, L3, L4, L6 |
| 5 | Contratos versionados y errores comunes | Cumple | `docs/api/README.md:1` y los cuatro artefactos de `docs/api/`; contrato `{ code, message, field, requestId }`; job `contracts` en CI. | C1, C2, L5 |
| 6 | CI en verde | Cumple | `.github/workflows/ci.yml:21,60,91,115,139,201,223` (backend, frontend, ai-service, documents-service, contracts, compose, docker-build) y job `soa-static`. | S6 |
| 7 | Documentación de entrega | Cumple | `README.md`, `backend/README.md`, `frontend/README.md`, [`docs/adr/README.md`](adr/README.md) y `CHANGELOG.md`. | S7 |
| 8 | Evidencia verificable | Cumple | [`scripts/verify-soa.sh`](../scripts/verify-soa.sh) y esta matriz; modos `--static`, `--full` y `--live`. | S10 |

## Brechas del informe

| # | Brecha | Estado | Evidencia | ID |
| --- | --- | --- | --- | --- |
| 1 | `ai-service` lee tablas del backend | Cerrada | F1 (`932af52c`): base `athenea_ai` y outbox `Ai_Index_Job`; `ai-service/app/config.py:19`; sin `"Document"`/`"ProjectDocument"`. | S1 |
| 2 | `ai-service` no es desplegable | Cerrada | F2 (`ffbbf82b`): `ai-service/Dockerfile`, servicios `ai`, `ollama` y `ollama-init` en Compose, sin puertos publicados. | S3, L1 |
| 3 | Un solo servicio de dominio | Cerrada | F3 (`2eef322b`): `documents-service` con BD, volumen, ClamAV y endpoints `/v1/files`; [ADR 0002](adr/0002-documents-service.md). | S3 |
| 4 | BD local sin uso / conexiones ambiguas | Cerrada | F5 (`4e2d6bc0`): `postgres` de Compose hospeda `athenea_ai` y `athenea_docs`; `athenea_core` usa `DATABASE_URL` (Neon/externo); [ADR 0004](adr/0004-persistencia-por-servicio.md). | S2, S9 |
| 5 | `backend/README.md` es la plantilla de NestJS | Cerrada | F6-B (`365968bc`): README real de módulos, comandos, variables y migraciones; sin `nestjs.com`. | S7 |
| 6 | Sin CI | Cerrada | F0 (`e0cb07bc`): `.github/workflows/ci.yml` con jobs del stack; corrección de contratos `e1d81887`. | S6 |
| 7 | Sin contratos ni errores homogéneos | Cerrada | F4 (`f1c9318d`): `/v1`, contrato de error común, `X-Request-Id`, OpenAPI/SDL en `docs/api/`; [ADR 0003](adr/0003-contratos-y-errores.md). | C1, C2, L5 |
| 8 | Artefactos de IA versionados | Cerrada | F6-A (`c3ad9245`): `git rm --cached`, `.gitignore` y nota de historial; [ADR 0007](adr/0007-artefactos-de-ia-fuera-de-la-entrega.md). | S8 |

## Comandos de reproducción

```bash
# Rápido: no levanta Docker ni ejecuta pruebas.
bash scripts/verify-soa.sh --static

# Completo: contratos + pruebas (requiere pnpm, uv y dependencias instaladas).
bash scripts/verify-soa.sh --full

# Vivo: requiere el stack levantado y sano.
docker compose up -d --build
bash scripts/verify-soa.sh --live
```

El job `soa-static` de GitHub Actions ejecuta solo `--static`; el modo vivo
queda como verificación manual porque tarda varios minutos y depende de Docker.

## Limitaciones conocidas

- **Archivos legacy:** las filas anteriores a F3 sin `file_id` se siguen
  sirviendo desde el volumen `uploads`. El retiro es la fase F8 opcional; ver
  [ADR 0008](adr/0008-archivos-legacy-y-plan-de-retiro.md).
- **Notificaciones:** siguen dentro del monolito. No se separaron como tercer
  servicio de dominio; es una decisión consciente y no afecta a los dos
  servicios de dominio existentes (`documents`, `ai`).
- **Descubrimiento:** se resuelve por variables de entorno, no con un registry
  dinámico; la justificación está en [ADR 0006](adr/0006-descubrimiento-por-entorno.md).
- **Postgres:** en desarrollo se comparte el servidor, pero no las bases ni los
  roles; el aislamiento es lógico, no físico ([ADR 0004](adr/0004-persistencia-por-servicio.md)).
- **Pruebas locales:** el modo `--full` puede fallar si la base local no tiene
  aplicadas todas las migraciones; el CI es la fuente de verdad.
- **Modo vivo:** requiere Docker Desktop, los `.env` copiados y varios minutos
  para que Ollama descargue los modelos la primera vez.
