# ai-service — RAG local de Athenea Manager

Microservicio FastAPI que responde preguntas **solo** con documentos
institucionales y de proyecto autorizados, usando dos modelos locales de
Ollama:

| Pieza | Valor |
| --- | --- |
| Chat | `qwen3:8b` |
| Embeddings | `qwen3-embedding:0.6b` (1024 dims) |
| Vector store | Postgres + pgvector, esquema `ai` (`ai.documents`, `ai.chunks`) |
| Puerto | `8010` (solo red interna; nunca se expone a Internet) |

Flujo de una consulta:

```
Navegador → Next.js (/api/graphql) → NestJS (askAssistant)
          → ai-service (/v1/query, X-AI-Token) → Ollama (red interna :11434)
```

El backend calcula el alcance (rol + proyectos) y el microservicio aplica
ese filtro **en SQL antes** de la búsqueda por similitud. El navegador nunca
habla con Ollama ni con este servicio.

## 1. Requisitos

**Con Docker Compose (recomendado):**

- Docker Desktop con Compose v2.
- ~8 GB de RAM y ~7 GB de disco para los modelos.

**Ejecución nativa (alternativa):**

- Python 3.12 (no 3.13) instalado en `D:\AI\python`.
- [uv](https://docs.astral.sh/uv/) instalado.
- Ollama nativo en `D:\AI\ollama` con `qwen3:8b` y `qwen3-embedding:0.6b`.

En ambos casos el servicio usa una base de datos **propia** (`athenea_ai`).
No usa la base del backend: el esquema `ai` y el corpus institucional le
pertenecen.

## 2. Docker Compose (recomendado)

Desde la raíz del repo:

```powershell
Copy-Item ai-service/.env.example ai-service/.env
# Edita ai-service/.env: AI_SERVICE_TOKEN debe coincidir con backend/.env
docker compose up -d --build
```

- `ollama-init` descarga `qwen3:8b` y `qwen3-embedding:0.6b` la primera vez
  (varios GB; sigue el progreso con `docker compose logs -f ollama-init`).
- `ai` y `ollama` no publican puertos: `api` alcanza el RAG en
  `http://ai:8010` por la red interna.
- `AI_DATABASE_URL`, `OLLAMA_BASE_URL` y `AI_CONTENT_ALLOWED_ORIGINS` los
  inyecta Compose; en el `.env` solo hace falta el token y los ajustes
  opcionales de modelos.
- Comprueba el estado con `docker compose ps`; `ai` queda `healthy` cuando
  Ollama responde y el esquema `ai` está creado.

Cargar el corpus institucional dentro del contenedor:

```powershell
docker compose exec ai python -m app.seed_documents
docker compose exec ai python -m app.ingest --all
```

## 2b. Instalación nativa (alternativa)

```powershell
$env:UV_CACHE_DIR   = 'D:\AI\cache\uv'
$env:PIP_CACHE_DIR  = 'D:\AI\cache\pip'
$env:UV_PROJECT_ENVIRONMENT = 'D:\AI\venvs\athenea-ai'

cd <ruta-del-repo>\ai-service
uv sync
```

Esto crea el entorno virtual en `D:\AI\venvs\athenea-ai` (no en C:).

## 3. Configuración

```powershell
Copy-Item .env.example .env
notepad .env
```

Con Docker Compose, Compose inyecta `AI_DATABASE_URL` y `OLLAMA_BASE_URL`;
solo hay que rellenar:

- `AI_SERVICE_TOKEN`: genera uno con `openssl rand -hex 32`
  (o `-join ((1..64) | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) })`).
  Debe coincidir con `AI_SERVICE_TOKEN` de `backend/.env`.

En ejecución nativa, además:

- `AI_DATABASE_URL`: base **propia** del ai-service (`athenea_ai`), nunca la
  del backend. Local: `postgresql://ai_user:ai_dev_password@localhost:5433/athenea_ai`.
- `AI_CONTENT_ALLOWED_ORIGINS`: orígenes desde los que se acepta
  `contentUrl` (backend nativo en `http://localhost:3001`; backend en
  Compose con el ai-service nativo en `http://localhost:3005`).

El mismo token debe ir en `backend/.env` como `AI_SERVICE_TOKEN`.

## 4. Crear el índice y cargar documentos

Con Ollama encendido (`D:\AI\ollama\ollama.exe serve`):

```powershell
# Corpus institucional inicial (idempotente) en ai.documents
uv run python -m app.seed_documents

# Indexar el corpus institucional (ai.documents)
uv run python -m app.ingest --all
```

O un solo documento:

```powershell
uv run python -m app.ingest --document <uuid-de-ai.documents>
```

La ingesta es idempotente: reemplaza los fragmentos de cada documento.
Si `ai.documents` está vacía, el asistente responderá siempre
"no encontré información suficiente" hasta que existan documentos.

## 4b. PDFs de proyecto (los envía el backend)

El `ai-service` **no** lee tablas ni volúmenes del backend. Cuando se sube,
edita o elimina un `ProjectDocument`, el backend escribe un trabajo en su
outbox `Ai_Index_Job` y un worker llama a `POST /v1/index` con una
`contentUrl` interna. El `ai-service` descarga el PDF por HTTP
(`X-AI-Token`) y extrae el texto.

La indexación es diferida: si el `ai-service` está caído, el backend
reintenta con backoff y no revierte la operación de negocio.

- `Team_only` → solo miembros del proyecto.
- `Shared_with_administration` → miembros + Coordinación, Comité y Administración.
- Los PDFs escaneados sin capa de texto se omiten (requieren OCR).

Indexar un PDF de proyecto manualmente:

```powershell
$token = '<AI_SERVICE_TOKEN>'
curl.exe -X POST http://127.0.0.1:8010/v1/index `
  -H "Content-Type: application/json" -H "X-AI-Token: $token" `
  -d '{\"sourceType\":\"project_document\",\"sourceId\":\"123\",\"projectId\":1,\"title\":\"Evidencia\",\"documentType\":\"Evidencia\",\"visibility\":\"team\",\"contentUrl\":\"http://localhost:3001/v1/internal/ai/documents/project_document/123/content\"}'
```

## 5. Arranque nativo (alternativa)

```powershell
uv run python -m app.main
```

Verificación:

```powershell
Invoke-RestMethod http://127.0.0.1:8010/health | ConvertTo-Json -Depth 5
```

`status` debe ser `ok`, con `chatModelPresent` y `embeddingModelPresent`
en `true` y `chunks` mayor que 0.

## 6. Autostart nativo (Programador de tareas)

Solo si ejecutas el servicio en el host. Con Docker Compose, el contenedor
`ai` arranca con `restart: unless-stopped`.

```powershell
$action = New-ScheduledTaskAction `
  -Execute 'D:\AI\venvs\athenea-ai\Scripts\python.exe' `
  -Argument '-m app.main' `
  -WorkingDirectory '<ruta-del-repo>\ai-service'

$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName 'Athenea ai-service' `
  -Action $action -Trigger $trigger -Settings $settings `
  -Description 'RAG local (Ollama + pgvector) para Athenea Manager'
```

## 7. Firewall (solo ejecución nativa)

Si el `ai-service` corre en el host y el backend en Docker, el backend llega
por `host.docker.internal`. Permite el puerto solo desde la subred de Docker:

```powershell
New-NetFirewallRule -DisplayName 'Athenea ai-service (Docker)' `
  -Direction Inbound -Protocol TCP -LocalPort 8010 `
  -RemoteAddress 172.16.0.0/12 -Action Allow
```

No abras `11434` (Ollama) ni `8010` al exterior.

## Endpoints

| Método | Ruta | Auth | Descripción |
| --- | --- | --- | --- |
| GET | `/health` | — | Estado de Ollama, modelos e índice |
| POST | `/v1/query` | `X-AI-Token` | Pregunta RAG con `scope` |
| POST | `/v1/index` | `X-AI-Token` | Indexa/reindexa una fuente (institucional o proyecto) |
| DELETE | `/v1/index/{sourceType}/{sourceId}` | `X-AI-Token` | Elimina los fragmentos de una fuente |

El contrato OpenAPI se publica en `/v1/openapi.json` (sin UI) y se versiona
en `docs/api/ai-service.openapi.json`. Los errores siguen el contrato común
`{ code, message, field, requestId }` descrito en `docs/api/README.md`.

`POST /v1/query`:

```json
{
  "question": "¿Qué requisitos tiene un proyecto?",
  "history": [{ "role": "user", "content": "..." }],
  "scope": { "userId": "...", "role": "COMMITTEE", "projectIds": [1, 2] },
  "topK": 4
}
```

## Garantías de seguridad

- Filtro de autorización en SQL (`role_access` + `project_id`) antes del
  `ORDER BY embedding <=> ...`.
- Si no hay fragmentos por encima de `AI_MIN_SIMILARITY`, responde con
  `grounded: false` y `refusalReason` en vez de inventar.
- Las citas se validan contra los fragmentos recuperados; un `[n]`
  inexistente se elimina del texto.
- Detección de inyección de prompt en la pregunta y en el prompt de sistema.
- Límite de consultas por usuario/minuto (`AI_RATE_LIMIT_PER_MINUTE`).
