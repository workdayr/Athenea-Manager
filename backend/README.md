# api — backend NestJS de Athenea Manager

Servicio de dominio del sistema. Expone GraphQL y REST bajo `/v1`, aplica las
reglas de negocio, conserva la metadata de los documentos y orquesta las
llamadas a `documents-service` y `ai-service`. El navegador nunca lo llama
directamente: lo hace el BFF de Next a través de Caddy.

## Módulos

La carpeta `src/` contiene:

| Módulo | Responsabilidad |
| --- | --- |
| `admin` | Administración de usuarios, roles y catálogos. |
| `ai` | Outbox `Ai_Index_Job`, worker de indexación y endpoint interno de contenido. |
| `archive` | Archivado y retención de proyectos. |
| `assistant` | Resolución GraphQL del asistente RAG. |
| `audit` | Registro de auditoría y consulta de eventos. |
| `auth` | BetterAuth, sesiones, roles y guards. |
| `calls` | Convocatorias y cupos. |
| `common` | Errores, filtros, request id, cifrado y utilidades compartidas. |
| `db` | Acceso a datos y utilidades de persistencia. |
| `documents` | Visibilidad, descarga y revisión de documentos. |
| `documents_client` | Cliente HTTP de `documents-service`. |
| `document_upload` | Carga segura, cuotas y validaciones de archivos. |
| `health` | `GET /health` y `GET /health/ready`. |
| `milestones` | Hitos, tareas y evidencia de estudiantes. |
| `notifications` | Notificaciones in-app y outbox de correo. |
| `products` | Productos de investigación. |
| `projects` | Registro, ciclo de vida y equipos de proyecto. |
| `proposal_evaluation` | Evaluación de propuestas y dictámenes. |
| `proposal_versions` | Versiones e historial de propuestas. |
| `reporting` | Dashboards y exportación de reportes. |
| `scripts` | Exportadores internos, incluido `contracts:export`. |
| `search` | Búsqueda institucional. |
| `teams` | Invitaciones y miembros de equipo. |

`generated/` contiene el cliente Prisma generado y no se edita a mano.

## Comandos

```bash
pnpm install
pnpm start:dev          # desarrollo con recarga
pnpm build              # compila a dist/
pnpm start:prod          # ejecuta dist/main.js
pnpm lint               # oxlint src/ test/
pnpm test               # pruebas unitarias (vitest)
pnpm test:e2e           # pruebas end-to-end
pnpm test:integration   # pruebas de integración
pnpm contracts:export   # regenera docs/api (SDL + OpenAPI)
```

## Variables de entorno

Copia `backend/.env.example` a `backend/.env`. Las claves principales son:

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Postgres del dominio (`athenea_core`); Neon o Postgres externo. |
| `BETTER_AUTH_SECRET` | Secreto de BetterAuth (mínimo 32 caracteres). |
| `BETTER_AUTH_URL` | URL pública del backend (`http://localhost:8080` con Caddy). |
| `PORT` | Puerto interno del API (`3001`). |
| `FRONTEND_ORIGIN` | Origen permitido por CORS. |
| `NODE_ENV` | `development`, `test` o `production`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth institucional opcional. |
| `AUTHORIZED_EMAIL_DOMAINS` | Dominios permitidos para registro. |
| `UPLOAD_DIR` | Volumen de archivos legacy (`/app/uploads` en Compose). |
| `SMTP_*` | Correo saliente; en desarrollo apunta a Mailpit. |
| `DATA_ENCRYPTION_KEY` | Clave de cifrado de campos sensibles. |
| `AI_SERVICE_URL` / `AI_SERVICE_TOKEN` | URL y token de `ai-service`. |
| `AI_CONTENT_BASE_URL` | URL interna que `ai-service` usa para descargar PDFs. |
| `DOCUMENTS_SERVICE_URL` / `DOCUMENTS_SERVICE_TOKEN` | URL y token de `documents-service`. |

El archivo `.env.example` documenta el resto de variables (intervalos de jobs,
límites de reintentos, retención y SMTP).

## Migraciones Prisma

Con `DATABASE_URL` configurada:

```bash
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
```

Para Neon, usa la URL directa (sin `-pooler`) al aplicar migraciones. El
servicio `postgres` de Compose **no** es la base del backend: solo hospeda
`athenea_ai` y `athenea_docs`.

## Contratos

Los contratos versionados viven en `docs/api/`. Para regenerarlos:

```bash
pnpm contracts:export
```

El job `contracts` de CI falla si `docs/api` cambia después de exportar.

## Documentación

- [README raíz](../README.md)
- [Contratos de API](../docs/api/README.md)
- [Decisiones de arquitectura](../docs/adr/)
- [Changelog](../CHANGELOG.md)
