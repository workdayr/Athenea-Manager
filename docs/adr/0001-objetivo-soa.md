# ADR 0001 — Objetivo SOA para Athenea Manager

- **Estado:** aceptado
- **Fecha:** 2026-11-25
- **Rama:** `fix/soa`
- **Contexto:** evaluación externa de la rama `develop` (informe `Athenea-Manager.pdf`)

## Contexto

El informe concluye que el sistema **no cumple el mínimo SOA** aunque tiene un
servicio de IA bien aislado. El repositorio es un monolito modular NestJS
(19 módulos de dominio, 24 modelos Prisma) más un microservicio FastAPI de RAG
que comparte la base de datos con el monolito.

Brechas verificadas en el código:

| Brecha | Evidencia |
| --- | --- |
| `ai-service` lee tablas del backend | `ai-service/app/ingest.py` (`FROM "Document"`) y `app/project_ingest.py` (`FROM "ProjectDocument"`) |
| `ai-service` no es desplegable | No hay `ai-service/Dockerfile`; Compose usa `host.docker.internal:8010` y rutas `D:\` |
| Un solo servicio de dominio | Todo el dominio corre en un proceso y una BD |
| BD local sin uso | `docker-compose.yml` mantiene un `postgres` que la app no usa (apunta a Neon) |
| README del backend | `backend/README.md` es la plantilla de NestJS |
| Sin CI | No existe `.github/`; las 55 suites no se ejecutan automáticamente |

## Decisión

Arquitectura objetivo:

```
Navegador
   │ HTTPS
   ▼
Caddy (gateway) ──► web (Next.js, BFF)
                        │ /api/*
                        ▼
                    api (NestJS, dominio) ──► Postgres athenea_core
                        │
                        ├──► documents-service ──► Postgres athenea_docs + volumen + ClamAV
                        └──► ai-service ─────────► Postgres athenea_ai (pgvector) ──► ollama
```

Decisiones concretas:

1. **`documents-service`** como segundo servicio de dominio (archivos +
   antivirus). Posee sus propios blobs, metadatos y BD. El backend conserva la
   metadata de dominio (`ProjectDocument`) y referencia el archivo por `file_id`.
2. **Persistencia propia por servicio**: bases lógicas separadas
   (`athenea_core`, `athenea_ai`, `athenea_docs`) con roles propios. En
   producción, proyecto/base separada en Neon para la IA. Ningún servicio lee
   tablas de otro.
3. **Ingesta por push**: el backend envía contenido/metadatos a
   `ai-service` (`POST /v1/index`) mediante una outbox transaccional. Se
   eliminan las consultas cruzadas y el `sync` periódico que lee
   `ProjectDocument`.
4. **Caddy como punto de entrada único**. `ai-service`, `documents-service` y
   `ollama` no publican puertos.
5. **Todo Docker**: `Dockerfile` por servicio, `docker compose up -d --build`
   levanta el stack completo en una máquina limpia.
6. **Artefactos de IA fuera de la entrega**: `CLAUDE.md`, `AGENTS.md`,
   `.devin/`, `.claude/`, `.cursor/`, `.agents/` se dejan de versionar
   (`git rm --cached` + `.gitignore`), conservando copias locales.

## Consecuencias

- Más piezas que operar (3 servicios + gateway + Ollama), pero cada una con
  contrato, BD y despliegue propios.
- La consistencia de la indexación pasa a ser eventual (outbox con reintentos),
  aceptable para un RAG.
- El backend deja de escribir archivos y de hablar con ClamAV; las subidas
  dependen de `documents-service` (fail-closed).
- Se gana evidencia directa para cada criterio de la rúbrica SOA.

## Plan de ejecución

| Fase | Contenido | Prioridad |
| --- | --- | --- |
| F0 | Baseline, CI y este ADR | P0 |
| F1 | BD propia de la IA + ingesta por push | P0 |
| F2 | `ai-service` dockerizado + Ollama en Compose | P0 |
| F3 | `documents-service` con BD y almacenamiento propios | P0 |
| F4 | OpenAPI/SDL, versionado y errores comunes | P1 |
| F5 | Caddy, descubrimiento por entorno y Compose limpio | P1 |
| F6 | README real, ADRs, CHANGELOG y limpieza de artefactos | P1 |
| F7 | Script de verificación y matriz de evidencia | P0 |

## Baseline de F0 (2026-11-25)

Comandos ejecutados en `fix/soa` antes de tocar arquitectura:

| Componente | Comando | Resultado |
| --- | --- | --- |
| Backend | `pnpm lint` | OK |
| Backend | `pnpm test` | 48 suites OK, 7 skipped; 362 tests OK, 39 skipped |
| Backend | `pnpm build` | OK |
| Frontend | `pnpm lint` | OK |
| Frontend | `pnpm build` | OK (22 rutas) |
| AI service | `uv run ruff check .` | 15 hallazgos corregidos (14 auto, 1 manual) |
| AI service | `uv run pytest -q` | 5 pruebas nuevas de utilidades |
| Compose | `docker compose -f docker-compose.yml config -q` | OK |

`docker-compose.prod.yml` se valida con `docker compose -f docker-compose.yml -f docker-compose.prod.yml config -q` desde F3 (con env files temporales en CI/local).

## Avance de F1 (2026-11-28)

- `ai-service` usa `AI_DATABASE_URL` (base propia) y crea el esquema `ai` con
  `ai.documents` y `ai.chunks`. Ya no consulta tablas del backend.
- El corpus institucional se siembra en `ai.documents` y se indexa con
  `python -m app.ingest`; los PDFs de proyecto llegan por `POST /v1/index`
  con `contentUrl` y el servicio los descarga por HTTP con `X-AI-Token`.
- El backend escribe una outbox transaccional `Ai_Index_Job` en la misma
  transacción del cambio de negocio; `AiIndexWorker` la publica con reintentos
  y backoff. El contenido se sirve en
  `GET /internal/ai/documents/project_document/:id/content`.
- `docker-compose.yml` crea la base `athenea_ai` y el rol `ai_user` al
  inicializar el volumen local de Postgres.

## Avance de F2 (2026-11-28)

- `ai-service/Dockerfile` (Python 3.12 + uv, usuario sin privilegios) y
  `.dockerignore`; el job `docker-build` de CI construye también esta imagen.
- Compose añade `ai`, `ollama` y `ollama-init`. Los modelos se descargan una
  vez en el volumen `ollama`; `ai` espera a que Ollama esté sano.
- `ai` y `ollama` no publican puertos. El backend usa `http://ai:8010` y
  `AI_CONTENT_BASE_URL=http://api:3001`; se elimina `host.docker.internal`.
- El healthcheck de `ai` exige `status: ok` (Ollama + esquema `ai`), por lo
  que en el primer arranque tarda lo que tarden los modelos.

## Avance de F3 (2026-11-28)

- Nuevo `documents-service` (FastAPI + psycopg) con **BD propia**
  (`athenea_docs`, rol `docs_user`) y **volumen propio**
  (`documents_data`). Expone `POST/GET/DELETE /v1/files` con `X-Docs-Token`.
- El antivirus clamd se traslada al servicio: escanea en memoria antes de
  escribir, con fail closed. El backend elimina `antivirus.service.ts` y ya
  no habla con clamd.
- `ProjectDocument` gana `file_id` (UUID del documents-service), `mime_type`
  y `file_url` nullable; `Decision_Report` gana `file_id`. Las filas legacy
  sin `file_id` se siguen sirviendo desde el volumen `uploads`.
- Los dictámenes PDF se generan en el backend y se suben al servicio; la
  descarga y el contenido interno para el RAG hacen de proxy.
- El RAG solo indexa PDFs: la evidencia de imagen u hoja de cálculo se omite
  y se purga del índice.
- Compose añade `documents` (sin puertos publicados) y CI construye su
  imagen y ejecuta `ruff`/`pytest`.

## Avance de F4 (2026-11-29)

- **Contratos versionados** en `docs/api/`: SDL de GraphQL
  (`backend.graphql`), OpenAPI del REST del backend y OpenAPI de
  `ai-service` y `documents-service`. CI los regenera y falla si hay deriva
  (`job contracts`).
- **Versionado HTTP**: todo el REST del backend vive bajo `/v1`; el BFF de
  Next reescribe `/api/*` a `/v1/*`. `health` y `graphql` quedan en rutas
  fijas. Los microservicios ya exponían `/v1`.
- **Contrato de error común** en los tres servicios:
  `{ code, message, field, requestId }`, con `X-Request-Id` propagado o
  generado. El backend añade `ApiExceptionFilter`, `ApiError` y middleware de
  request id; los servicios FastAPI usan handlers equivalentes. GraphQL
  conserva `extensions.code`.
- OpenAPI del backend en `/v1/openapi.json` (UI solo fuera de producción);
  los microservicios publican su JSON en `/v1/openapi.json` sin UI.
- Detalle en `docs/api/README.md`.

## Avance de F5 (2026-11-30)

- **Gateway Caddy** (`caddy:2-alpine`) como único punto de entrada. Publica
  `8080:80` en desarrollo y `127.0.0.1:8080` en producción (Cloudflare
  Tunnel). `docker/caddy/Caddyfile` enruta `/*` → `web:3000`, expone
  `/healthz` para el healthcheck y reenvía `X-Request-Id` (genera un UUID si
  el cliente no manda uno) con timeouts de 125 s, por encima del proxy de
  Next (120 s).
- **Ningún otro contenedor publica puertos**: se quitan `api` (3005), `web`
  (3009), `postgres` (5433) y `clamav` (3310). La UI de Mailpit se publica a
  través de Caddy en `127.0.0.1:8025` (solo desarrollo); en producción ese
  puerto no se publica.
- **Descubrimiento por entorno**: `docker-compose.yml` toma de `.env`
  (`BACKEND_URL`, `AI_SERVICE_URL`, `AI_CONTENT_BASE_URL`,
  `AI_CONTENT_ALLOWED_ORIGINS`, `DOCUMENTS_SERVICE_URL`, `AI_DATABASE_URL`,
  `DOCS_DATABASE_URL`, puertos de Caddy y credenciales de Postgres) con
  defaults de desarrollo. `web` recibe `BACKEND_URL` como build arg porque
  los `rewrites()` de Next se hornean en build.
- **Datos persistentes**: `docker-compose.prod.yml` usa `ATHENEA_DATA_DIR`
  (default `./data`) en lugar de rutas absolutas de Windows.
- **Origen de Caddy en auth**: `http://localhost:8080` y
  `http://127.0.0.1:8080` se aceptan en `trustedOrigins` de BetterAuth y en
  CORS, para que el login funcione a través del gateway sin configurar
  `FRONTEND_ORIGIN`.
- **Ejemplos de entorno**: `.env.example` raíz (Compose) y
  `frontend/.env.example`; se actualizan los de `backend`, `ai-service` y
  `documents-service` (sin referencias a 3005/5433 ni
  `host.docker.internal`).
- **CI**: el job `compose` valida base y override de producción y ejecuta
  `caddy validate` sobre el Caddyfile versionado.
- **Arranque en contenedor**: `documents-service` no iniciaba servidor
  (`CMD python -m app.main` solo importaba el módulo); se añadió `run()` con
  uvicorn como en `ai-service`. `web` fija `HOSTNAME=0.0.0.0` para que el
  server standalone de Next escuche en loopback (healthcheck) y acepte el
  proxy de Caddy.

## Avance de F6 (2026-12-01)

- **README de entrega**: `README.md` en la raíz (arquitectura, arranque,
  migraciones, pruebas, contratos y seguridad), `backend/README.md` real y
  `frontend/README.md` con el rol de BFF.
- **ADRs**: se añadieron `0002`–`0008` y el índice `docs/adr/README.md`; cubren
  `documents-service`, contratos/errores, persistencia por servicio, ingesta
  por outbox, descubrimiento por entorno, artefactos de IA y archivos legacy.
- **CHANGELOG**: entrada de cierre SOA bajo “No publicado” con versión
  propuesta `0.10.0` y referencias a los commits de F0–F6.
- **Artefactos de IA**: `frontend/CLAUDE.md`, `frontend/AGENTS.md` y los skills
  de `backend/.agents|.claude|.cursor|.devin` se desversionaron con
  `git rm --cached` y quedaron cubiertos por `.gitignore` (ADR 0007).

## Avance de F7 (2026-12-01)

- **`scripts/verify-soa.sh`**: modos `--static` (rápido, por defecto), `--full`
  (contratos + pruebas) y `--live` (stack levantado). Imprime PASS/FAIL/SKIP y
  devuelve código distinto de cero si algo falla.
- **`docs/SOA-EVIDENCIA.md`**: matriz de 8 criterios y 8 brechas con evidencia,
  comando y ID de verificación, más limitaciones conocidas.
- **CI**: job `soa-static` que ejecuta `bash scripts/verify-soa.sh --static`.
  El modo vivo queda como verificación manual.
- **README raíz**: enlaza la matriz y el script en la sección “Verificación
  SOA”.

## Criterios de aceptación globales

1. `rg 'FROM "Document"|FROM "ProjectDocument"' ai-service` no devuelve nada.
2. Cada servicio arranca con su propia cadena de conexión y su propio rol.
3. `docker compose up -d --build` levanta todo el stack y todos los
   healthchecks quedan `healthy`.
4. El navegador solo alcanza `web`/Caddy; `ai`, `documents` y `ollama` no
   publican puertos.
5. OpenAPI de `ai-service`/`documents-service` y SDL de GraphQL versionados.
6. CI en verde en cada push a `fix/**` y en PR a `develop`.
