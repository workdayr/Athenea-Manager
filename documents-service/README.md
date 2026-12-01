# documents-service — archivos con BD y almacenamiento propios

Microservicio FastAPI que guarda los binarios de Athenea Manager. Es el
**dueño** de la tabla `documents` y del volumen de archivos: el backend
conserva la metadata de dominio (`ProjectDocument`, `Decision_Report`) y
referencia cada archivo por `file_id`.

| Pieza | Valor |
| --- | --- |
| Base de datos | Postgres propia, `athenea_docs` (rol `docs_user`) |
| Almacenamiento | `DOCS_STORAGE_DIR` (volumen `documents_data`) |
| Antivirus | clamd INSTREAM, fail closed |
| Puerto | `8020` (solo red interna; nunca se expone a Internet) |

Flujo de una subida:

```
Navegador → Next.js → NestJS (valida reglas de negocio)
          → documents-service (POST /v1/files, X-Docs-Token)
          → clamd (INSTREAM) → disco propio + tabla documents
```

El backend nunca escribe en `athenea_docs` ni en `documents_data`, y este
servicio nunca lee tablas del backend.

## 1. Endpoints

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/health` | Estado de la BD y del almacenamiento |
| `POST` | `/v1/files` | Sube un archivo multipart (`file`) |
| `GET` | `/v1/files/{fileId}` | Descarga el archivo |
| `DELETE` | `/v1/files/{fileId}` | Borra el archivo (idempotente) |

Todos los endpoints salvo `/health` exigen `X-Docs-Token`.

El contrato OpenAPI se publica en `/v1/openapi.json` (sin UI) y se versiona
en `docs/api/documents-service.openapi.json`. Los errores siguen el contrato
común `{ code, message, field, requestId }` descrito en `docs/api/README.md`.

La subida responde:

```json
{
  "fileId": "7f1c...",
  "originalName": "evidencia.pdf",
  "contentType": "application/pdf",
  "sizeBytes": 12345,
  "sha256": "...",
  "createdAt": "2026-11-28T18:00:00+00:00"
}
```

Reglas:

- Tamaño máximo `DOCS_MAX_FILE_BYTES` (25 MB por defecto).
- El archivo se escanea **antes** de guardarse. Si clamd no responde o
  detecta malware, la subida se rechaza (422/503) y no queda nada en disco.
- El nombre original nunca se usa como ruta: en disco se usa el UUID con
  sharding (`ab/cd/<uuid>`).
- El borrado marca `deleted_at` y elimina el binario; repetirlo no es error.

## 2. Docker Compose (recomendado)

Desde la raíz del repo:

```powershell
Copy-Item documents-service/.env.example documents-service/.env
# Edita documents-service/.env: DOCS_SERVICE_TOKEN debe coincidir con
# DOCUMENTS_SERVICE_TOKEN de backend/.env
docker compose up -d --build
```

- Compose inyecta `DOCS_DATABASE_URL`, `DOCS_STORAGE_DIR` y `CLAMAV_HOST`.
- `documents` no publica puertos: `api` lo alcanza en
  `http://documents:8020` por la red interna.
- El volumen `documents_data` es independiente del volumen `uploads` del
  backend.
- Comprueba el estado con `docker compose ps`; `documents` queda `healthy`
  cuando la BD y el disco responden.

## 3. Ejecución nativa (alternativa)

Requisitos: Python 3.12, [uv](https://docs.astral.sh/uv/) y clamd local.

```powershell
cd documents-service
Copy-Item .env.example .env
notepad .env
uv sync
uv run python -m app.main
```

## 4. Pruebas y lint

```powershell
cd documents-service
uv run ruff check .
uv run pytest
```

Las pruebas cubren el almacenamiento (sharding, escritura atómica, rutas
fuera del volumen), el protocolo INSTREAM y la autenticación por token.

## 5. Notas de migración

- Las filas antiguas de `ProjectDocument` sin `file_id` siguen sirviéndose
  desde el volumen `uploads` del backend mientras se migran.
- Los dictámenes nuevos se generan en el backend y se suben aquí; el
  `Decision_Report` guarda `file_id` y mantiene `file_path` solo como
  compatibilidad.
