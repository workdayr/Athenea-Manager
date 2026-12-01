# Contratos de API (F4)

Artefactos versionados que describen la interfaz de cada servicio. CI los
regenera y falla si el resultado no coincide con lo commiteado.

| Archivo | Servicio | Formato |
| --- | --- | --- |
| `backend.graphql` | `api` (NestJS) | SDL de GraphQL |
| `backend.openapi.json` | `api` (NestJS) | OpenAPI 3.0 (REST) |
| `ai-service.openapi.json` | `ai-service` (FastAPI) | OpenAPI 3.1 |
| `documents-service.openapi.json` | `documents-service` (FastAPI) | OpenAPI 3.1 |

## Versionado

- **HTTP**: los servicios exponen su contrato bajo `/v1`. Un cambio
  incompatible publica `/v2` y mantiene `/v1` durante una ventana de
  deprecación. `GET /health` queda fuera del prefijo porque lo consume el
  orquestador en una ruta fija.
- **GraphQL**: el esquema evoluciona de forma **aditiva**. Se pueden añadir
  tipos, campos y argumentos opcionales; quitar o renombrar campos requiere
  un campo nuevo y marcar el anterior con `@deprecated`.
- **Backend REST**: el BFF de Next reescribe `/api/*` hacia `/v1/*`; el
  navegador nunca llama al backend directamente.
- **Servicios internos** (`ai-service`, `documents-service`): solo los alcanza
  la red de Compose; su contrato se autentica con token de servicio.

## Contrato de error común

Todos los servicios REST responden con el mismo cuerpo:

```json
{
  "code": "MALWARE_DETECTED",
  "message": "El archivo contiene malware y no puede guardarse.",
  "field": "file",
  "requestId": "6f1c2f1e9b7a4a0f9d3c2b1a0e8d7c6b"
}
```

- `code`: identificador estable de negocio (no cambia entre versiones dentro
  de `/v1`).
- `message`: texto apto para el usuario final.
- `field`: campo del formulario que causó el error, o `null`.
- `requestId`: mismo valor que la cabecera `X-Request-Id`; se propaga desde el
  gateway o se genera en el servicio.

GraphQL conserva el formato estándar (`errors[].message`) y expone el mismo
código en `errors[].extensions.code`; `X-Request-Id` viaja en la cabecera.

### Códigos habituales

| Código | HTTP | Origen |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 / 422 | Datos o archivo inválidos |
| `UNAUTHORIZED` | 401 | Token de sesión o de servicio inválido |
| `FORBIDDEN` | 403 | Sin permiso sobre el recurso |
| `NOT_FOUND` | 404 | Recurso inexistente |
| `PAYLOAD_TOO_LARGE` | 413 | Archivo sobre el límite |
| `MALWARE_DETECTED` | 422 | Antivirus rechazó el archivo |
| `DOCS_REJECTED` | 422 | documents-service rechazó el archivo |
| `RATE_LIMITED` | 429 | Límite de consultas del ai-service |
| `INTERNAL_ERROR` | 500 | Fallo no controlado (sin detalles internos) |
| `AI_SCHEMA_UNAVAILABLE` | 503 | Esquema `ai` no listo |
| `ANTIVIRUS_UNAVAILABLE` | 503 | clamd no disponible (fail closed) |
| `SERVICE_UNAVAILABLE` | 503 | Dependencia caída |
| `UPSTREAM_TIMEOUT` | 504 | Timeout contra otro servicio |

## Regenerar

```bash
# Backend (SDL + OpenAPI REST)
cd backend && pnpm contracts:export

# Microservicios
cd ai-service && uv run python -m scripts.export_openapi
cd documents-service && uv run python -m scripts.export_openapi
```

El job `contracts` de CI ejecuta los tres y compara con `docs/api/`.
