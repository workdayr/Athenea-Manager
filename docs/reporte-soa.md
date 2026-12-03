# Reporte de cumplimiento SOA: Athenea Manager

Equipo: Steve Julian Rodriguez Rodarte, Alejandro Arellano Hernandez, Julio Cesar De La Cruz Gurrola, Armando Guadalupe Aguilar Reyes | Repositorio: <https://github.com/workdayr/Athenea-Manager> | Rama: `develop` | Commit evaluado: `778afdc6` | Fecha: 2026-12-02

Rúbrica aplicada: 9 criterios, 99 puntos. `Cumple` = 100% del criterio, `Parcial` = 50%, `No cumple` = 0%.

## Arquitectura en una frase

Caddy es el único punto de entrada y enruta al BFF de Next.js (`web`), que reescribe `/api/*` hacia el backend NestJS (`api`); este último es el único que llama por la red interna de Compose a `documents-service` (archivos en `athenea_docs`, volumen propio y ClamAV) y a `ai-service` (RAG en `athenea_ai` con pgvector y Ollama), autenticándose con tokens de servicio.

## Servicios del sistema

| Servicio | Responsabilidad | Tecnología | Base de datos propia | Puerto |
| --- | --- | --- | --- | --- |
| `caddy` | Gateway y entrada única del stack | Caddy 2 | — | 8080 publicado → 80 interno |
| `web` | UI y BFF: resuelve `/api/*` hacia `api` | Next.js (standalone) | — | 3000 interno |
| `api` | Dominio: proyectos, convocatorias, evaluación, auth, RBAC | NestJS + Prisma + GraphQL/REST | PostgreSQL `athenea_core` (Neon o Postgres externo, según `DATABASE_URL`) | 3001 interno |
| `documents-service` | Almacenamiento y entrega de archivos, antivirus | FastAPI + psycopg | PostgreSQL `athenea_docs` (rol `docs_user`) + volumen `documents_data` | 8020 interno |
| `ai-service` | RAG: indexación, recuperación y generación con citas | FastAPI + pgvector | PostgreSQL `athenea_ai` (rol `ai_user`) | 8010 interno |
| `postgres` | Servidor de las bases de `ai` y `documents` | `pgvector/pgvector:pg16` | `athenea_ai` y `athenea_docs` (roles separados) | 5432 interno |
| `clamav` | Escaneo antivirus fail-closed | ClamAV / clamd | — | 3310 interno |
| `ollama` | Runtime de los modelos del asistente | Ollama | Volumen `ollama` de modelos (no es base de datos) | 11434 interno |
| `mailpit` | Captura de correo en desarrollo | Mailpit | — | 1025/8025 (UI vía Caddy) |

Referencias: `docker-compose.yml:13` (caddy), `:39` (api), `:92` (web), `:127` (ai), `:164` (documents), `:200` (ollama), `:229` (postgres), `:256` (clamav), `:276` (mailpit). Solo Caddy publica puertos (`docker-compose.yml:17-21`).

## Tabla de cumplimiento

| # | Criterio | Estado (Cumple / Parcial / No cumple) | Evidencia (ruta, línea o enlace) | Brecha detectada | Acción correctiva y responsable |
| --- | --- | --- | --- | --- | --- |
| 1 | Servicios independientes (15 pts) | Cumple | `docker-compose.yml:13,39,92,127,164`; `backend/Dockerfile`, `frontend/Dockerfile`, `ai-service/Dockerfile`, `documents-service/Dockerfile`; `docs/adr/0002-documents-service.md:1` | Ninguna | — |
| 2 | Persistencia propia (15 pts) | Cumple | `ai-service/app/config.py:19` (`ai_database_url`); `documents-service/app/config.py:21` (`docs_database_url`); `backend/prisma.config.ts:7` (`DATABASE_URL`); `docker/postgres/init/01-athenea-ai.sql` y `02-athenea-docs.sql`; `docs/adr/0004-persistencia-por-servicio.md:17-23` | En desarrollo el servidor Postgres es compartido; el aislamiento es lógico (bases y roles), no físico. Está declarado en el ADR 0004. | Acción 3 (separación física en producción) — Steve Julian Rodriguez Rodarte |
| 3 | Contratos explícitos (12 pts) | Cumple | `docs/api/README.md:1-11`; `docs/api/backend.graphql`, `docs/api/backend.openapi.json`, `docs/api/ai-service.openapi.json`, `docs/api/documents-service.openapi.json`; job `contracts` en `.github/workflows/ci.yml:139` | Ninguna | — |
| 4 | Comunicación por red (12 pts) | Cumple | `docker/caddy/Caddyfile:3`; `docker-compose.yml:59` (`AI_SERVICE_URL`), `:63` (`DOCUMENTS_SERVICE_URL`), `:137` (`AI_DATABASE_URL`), `:173` (`DOCS_DATABASE_URL`); `backend/src/documents_client/documents.client.ts:85-107` (timeout y `DOCS_TIMEOUT`/`DOCS_UNAVAILABLE`); `backend/src/ai/ai-client.service.ts:53-97` (timeout y `AI_SERVICE_TIMEOUT`/`AI_SERVICE_UNAVAILABLE`) | Ninguna | — |
| 5 | Punto de entrada común (8 pts) | Cumple | `docker/caddy/Caddyfile:13-55` (todo va a `web:3000`); `docker-compose.yml:17-21` (solo Caddy publica); `frontend/next.config.ts:34-38` (BFF reescribe `/api/*`) | Ninguna | — |
| 6 | Despliegue independiente (15 pts) | Cumple | Dockerfiles por servicio; job `docker-build` en `.github/workflows/ci.yml:233`; arranque reproducible con `docker compose up -d --build`; `docs/adr/0002-documents-service.md:1` | La arquitectura no usa broker de mensajes; las bases sí se levantan en el Compose raíz. | — |
| 7 | Descubrimiento de servicios (2 pts) | Parcial (1/2) | `docs/adr/0006-descubrimiento-por-entorno.md:17-28`; `docker-compose.yml:59,63,137,173` (valores por entorno); **URLs fijas de fallback**: `frontend/next.config.ts:7` (`http://localhost:3001`) y `ai-service/app/config.py:21,39-41` (`http://127.0.0.1:11434` y orígenes locales) | Hay configuración por entorno, pero persisten URLs fijas como valor por defecto en dos puntos del código. La matriz del repo lo consideraba Cumple vía ADR 0006; con la rúbrica estricta corresponde Parcial. | Acción 5 (eliminar los fallbacks y fallar si falta la variable) — Steve Julian Rodriguez Rodarte |
| 8 | Errores, versionado, pruebas y documentación (10 pts) | Cumple | `backend/src/common/errors/api-exception.filter.ts:98-126` (contrato `code/message/field/requestId`); `docs/api/README.md:27-48`; rutas `/v1` en `ai-service/app/main.py:5-7` y `documents-service/app/main.py:151,216,257`; pruebas en `backend/src/**/*.spec.ts`, `ai-service/tests/` y `documents-service/tests/`; jobs `backend`, `frontend`, `ai-service`, `documents-service`, `contracts`, `soa-static` en `.github/workflows/ci.yml:21,60,91,115,139,201`; `CHANGELOG.md:109`; `README.md` raíz; `docs/SOA-EVIDENCIA.md:12-23` | El modo `--full` local depende de que la base tenga aplicadas todas las migraciones; el CI es la fuente de verdad. | Acción 4 (automatizar `--full` y `--live` con migraciones) — Alejandro Arellano Hernandez |
| 9 | Seguridad entre servicios (10 pts) | Cumple | `ai-service/app/main.py:104-107` (cabecera `X-AI-Token`); `documents-service/app/main.py:74-86` (`X-Docs-Token`); `backend/src/documents_client/documents.client.ts:49-91` y `backend/src/ai/ai-client.service.ts:42-62` (envío de tokens); `backend/src/main.ts:24-41` (CORS con orígenes explícitos); `docker-compose.yml:17-21` (servicios internos sin puertos publicados); `.gitignore` ignora todos los `.env` y solo se versionan los `.env.example` | Los tokens son secretos estáticos por entorno; no hay rotación automática. | Acción 2 (rotación y gestión de secretos) — Armando Guadalupe Aguilar Reyes |

**Puntaje: 98 de 99 (99%).** Ocho criterios en `Cumple` (15+15+12+12+8+15+10+10 = 97 puntos) y uno en `Parcial` (1 de 2 puntos). La matriz detallada de criterios y brechas del informe externo está en `docs/SOA-EVIDENCIA.md` (8/8 criterios y 8/8 brechas cerradas), verificable con `bash scripts/verify-soa.sh --static`.

Verificación ejecutada el 2026-12-02 sobre `develop` (`778afdc6`): **10 PASS, 0 FAIL, 0 SKIP**. En GitHub Actions, el PR #18 cerró con **todos los checks en verde**, incluido el job `soa-static`.

## Plan de corrección

| # | Acción | Impacto | Responsable | Fecha |
| --- | --- | --- | --- | --- |
| 1 | Retirar los archivos legacy del volumen `uploads` y cerrar F8 (`docs/adr/0008-archivos-legacy-y-plan-de-retiro.md:42-44`): migrar las filas sin `file_id` y eliminar la ruta de compatibilidad. | Alto: completa la separación de almacenamiento iniciada en F3. | Julio Cesar De La Cruz Gurrola | 2026-12-19 |
| 2 | Definir rotación y gestión de los tokens servicio-a-servicio (`AI_SERVICE_TOKEN`, `DOCUMENTS_SERVICE_TOKEN`) y de `DATA_ENCRYPTION_KEY`, con procedimiento documentado. | Alto: reduce el riesgo de credenciales estáticas filtradas. | Armando Guadalupe Aguilar Reyes | 2026-12-15 |
| 3 | Separar físicamente las bases en producción: proyecto/instancia de Postgres dedicada por servicio (o Neon separado para `athenea_core`, `athenea_ai` y `athenea_docs`). | Medio-alto: convierte el aislamiento lógico en físico. | Steve Julian Rodriguez Rodarte | 2026-12-12 |
| 4 | Automatizar `verify-soa.sh --full` y `--live` en un job programado con migraciones aplicadas, para que la verificación no dependa de una base local. | Medio: evita falsos negativos locales. | Alejandro Arellano Hernandez | 2026-12-15 |
| 5 | Eliminar las URLs fijas de fallback (`frontend/next.config.ts:7`, `ai-service/app/config.py:21,39-41`) y hacer que el arranque falle si falta la variable de entorno correspondiente. | Medio: convierte el criterio 7 de Parcial a Cumple. | Steve Julian Rodriguez Rodarte | 2026-12-12 |

## Declaración de honestidad

Confirmamos que la evidencia citada existe en la rama y commit indicados.

- Rama: `develop`
- Commit: `778afdc6` (merge del PR #18, cierre F6–F7)
- Fecha de verificación: 2026-12-02
- Los cambios locales del panel `/ops` y el plan de trabajo `docs/plan-fases-soa.md` no forman parte del repositorio y no se usan como evidencia.
