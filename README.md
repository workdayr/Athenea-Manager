# Athenea Manager

Sistema de gestión de investigación institucional (UNIPOLI Durango): registro de
proyectos, convocatorias, evaluación de propuestas por comité, carga segura de
documentos y paneles por rol.

## Arquitectura

```text
Navegador
   │ HTTP/HTTPS
   ▼
Caddy (gateway) ──► web (Next.js, BFF)
                        │ /api/*
                        ▼
                    api (NestJS, dominio) ──► Postgres athenea_core
                        │
                        ├──► documents-service ──► Postgres athenea_docs + volumen + ClamAV
                        └──► ai-service ─────────► Postgres athenea_ai (pgvector) ──► ollama
```

El navegador solo habla con Caddy. El BFF de Next resuelve `/api/*` hacia
`api:3001`; `api` es el único que llama a `documents-service` y `ai-service`.

| Servicio | Tecnología | Puerto interno | Persistencia |
| --- | --- | --- | --- |
| `caddy` | Caddy 2 | 80 (publicado como `8080`) | — |
| `web` | Next.js (standalone) | 3000 | — |
| `api` | NestJS + GraphQL/REST | 3001 | Neon (`DATABASE_URL`) o Postgres externo |
| `documents` | FastAPI + psycopg | 8020 | `athenea_docs` + volumen `documents_data` |
| `ai` | FastAPI + Ollama | 8010 | `athenea_ai` (pgvector) |
| `clamav` | ClamAV / clamd | 3310 | — |
| `ollama` | Ollama | 11434 | volumen `ollama` |
| `postgres` | PostgreSQL 16 + pgvector | 5432 | volumen `pgdata` |
| `mailpit` | Mailpit | 1025 / 8025 | — |

`api` no usa el Postgres de Compose para su dominio: apunta a Neon o a un
Postgres externo mediante `DATABASE_URL`. El Postgres de Compose hospeda solo
`athenea_ai` y `athenea_docs`, con los roles `ai_user` y `docs_user`.

## Arranque rápido

Requisitos: Docker Desktop con Compose v2, ~8 GB de RAM y ~7 GB de disco para
los modelos de Ollama.

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
cp ai-service/.env.example ai-service/.env
cp documents-service/.env.example documents-service/.env
docker compose up -d --build
```

En PowerShell usa `Copy-Item` (los `.env.example` incluyen el ejemplo).

Antes de levantar el stack, completa como mínimo:

- `backend/.env`: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `DATA_ENCRYPTION_KEY`,
  `AI_SERVICE_TOKEN` y `DOCUMENTS_SERVICE_TOKEN`.
- `ai-service/.env`: `AI_SERVICE_TOKEN` (el mismo valor que en `backend/.env`).
- `documents-service/.env`: `DOCS_SERVICE_TOKEN` (el mismo valor que
  `DOCUMENTS_SERVICE_TOKEN` en `backend/.env`).
- Opcional: credenciales de Google OAuth y SMTP.

La primera vez `ollama-init` descarga `qwen3:8b` y
`qwen3-embedding:0.6b`; el healthcheck de `ai` tarda varios minutos. Sigue el
progreso con `docker compose logs -f ollama-init` y el estado con
`docker compose ps`.

## Puertos y URLs

| URL | Uso |
| --- | --- |
| <http://localhost:8080> | Aplicación (Caddy → web → api) |
| <http://localhost:8025> | Mailpit (solo desarrollo) |
| <http://localhost:8080/healthz> | Liveness del gateway |

Solo Caddy publica puertos. `api`, `web`, `ai`, `documents`, `ollama`,
`postgres` y `clamav` viven en la red interna de Compose.

## Migraciones y datos

### Backend (Prisma)

Con `DATABASE_URL` configurada en `backend/.env`:

```bash
cd backend
pnpm install
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
```

Para Neon, aplica las migraciones con la URL directa (sin el sufijo `-pooler`);
los detalles están en `backend/.env.example`.

### Corpus institucional del RAG

```bash
docker compose exec ai python -m app.seed_documents
docker compose exec ai python -m app.ingest --all
```

La ingesta es idempotente y reemplaza los fragmentos de cada documento. Sin
corpus, el asistente responde que no encontró información suficiente. Los PDFs
de proyecto llegan solos por la outbox `Ai_Index_Job`; el detalle está en
[`ai-service/README.md`](ai-service/README.md).

## Pruebas y calidad

| Componente | Lint | Pruebas | Build |
| --- | --- | --- | --- |
| `backend` | `pnpm lint` | `pnpm test` | `pnpm build` |
| `frontend` | `pnpm lint` | — (CI valida el build) | `pnpm build` |
| `ai-service` | `uv run ruff check .` | `uv run pytest -q` | — |
| `documents-service` | `uv run ruff check .` | `uv run pytest -q` | — |

Ejecuta cada comando dentro de su carpeta. El CI de GitHub Actions
(`.github/workflows/ci.yml`) corre los jobs `backend`, `frontend`,
`ai-service`, `documents-service`, `contracts`, `compose` y `docker-build` en
cada push a `fix/**`/`feature/**` y en cada PR a `develop`.

## Verificación SOA

```bash
bash scripts/verify-soa.sh --static   # rápido: no levanta el stack
bash scripts/verify-soa.sh --full     # contratos + pruebas
bash scripts/verify-soa.sh --live     # stack levantado
```

La matriz de evidencia está en [`docs/SOA-EVIDENCIA.md`](docs/SOA-EVIDENCIA.md).

## Contratos de API

Los contratos versionados viven en [`docs/api/README.md`](docs/api/README.md):

- [`backend.graphql`](docs/api/backend.graphql) — SDL de GraphQL.
- [`backend.openapi.json`](docs/api/backend.openapi.json) — OpenAPI del REST.
- [`ai-service.openapi.json`](docs/api/ai-service.openapi.json) — OpenAPI del RAG.
- [`documents-service.openapi.json`](docs/api/documents-service.openapi.json) —
  OpenAPI de archivos.

Para regenerarlos:

```bash
cd backend && pnpm contracts:export
cd ai-service && uv run python -m scripts.export_openapi
cd documents-service && uv run python -m scripts.export_openapi
```

## Documentación

- [`Athenea_Manager_SRS.md`](Athenea_Manager_SRS.md) — requisitos.
- [`software_architecture_and_design_athenea_manager.md`](software_architecture_and_design_athenea_manager.md)
  — arquitectura y diseño.
- [`docs/adr/`](docs/adr/) — decisiones de arquitectura.
- [`CHANGELOG.md`](CHANGELOG.md) — historial de versiones.
- [`docker/backup/README.md`](docker/backup/README.md) — respaldo y restauración.
- [Matriz de evidencia SOA](docs/SOA-EVIDENCIA.md) y
  [script de verificación](scripts/verify-soa.sh).

## Seguridad

- **Antivirus fail-closed:** `documents-service` escanea antes de escribir y
  rechaza la subida si clamd no responde; ver
  [`documents-service/app/antivirus.py`](documents-service/app/antivirus.py).
- **Cifrado de campos sensibles:** `backend/src/common/crypto/crypto.service.ts`
  con `DATA_ENCRYPTION_KEY`.
- **Auditoría:** registro de acciones en `backend/src/audit/`.
- **RBAC:** guard de roles en `backend/src/auth/roles.guard.ts`.
- **RAG con filtro de permisos:** el alcance por rol y proyecto se aplica en SQL
  antes de la búsqueda; ver `ai-service/app/retrieval.py` y
  `ai-service/app/db.py`.
- **Tokens servicio a servicio:** `X-AI-Token` y `X-Docs-Token`; `ai` y
  `documents` no publican puertos.
