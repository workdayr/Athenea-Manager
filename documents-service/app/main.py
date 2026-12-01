"""API HTTP del microservicio de documentos de Athenea Manager.

Endpoints:
  GET    /health                  estado de BD y almacenamiento
  POST   /v1/files                sube un archivo (multipart)
  GET    /v1/files/{fileId}       descarga el archivo
  DELETE /v1/files/{fileId}       elimina el archivo (idempotente)

Autenticación servicio-a-servicio: cabecera `X-Docs-Token`.

El servicio solo escribe en su propia base (`DOCS_DATABASE_URL`) y en su
propio directorio (`DOCS_STORAGE_DIR`). El backend conserva la metadata de
dominio (`ProjectDocument`, `Decision_Report`) y referencia el archivo por
`file_id`; nunca lee estas tablas ni este volumen.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
import uuid
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, File, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import APIKeyHeader

from .antivirus import scan
from .config import get_settings
from .db import create_pool, init_schema
from .errors import ApiError, install_error_handlers
from .models import FileMetadata, HealthResponse
from .storage import FileStorage, StorageError

log = logging.getLogger("athenea.documents")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

    pool = await create_pool(settings.docs_database_url)
    await init_schema(pool)
    storage = FileStorage(settings.docs_storage_dir)
    storage.ensure_ready()

    app.state.pool = pool
    app.state.storage = storage
    app.state.settings = settings
    log.info("documents-service listo en %s:%s", settings.docs_service_host, settings.docs_service_port)
    try:
        yield
    finally:
        await pool.close()


app = FastAPI(
    title="Athenea documents-service",
    version="0.1.0",
    lifespan=lifespan,
    openapi_url="/v1/openapi.json",
    docs_url=None,
    redoc_url=None,
)
install_error_handlers(app)


docs_token_header = APIKeyHeader(name="X-Docs-Token", auto_error=False)


def require_token(
    request: Request,
    x_docs_token: Annotated[str | None, Depends(docs_token_header)] = None,
) -> None:
    expected: str = request.app.state.settings.docs_service_token
    if not x_docs_token or not secrets.compare_digest(x_docs_token, expected):
        raise ApiError(401, "UNAUTHORIZED", "Token de servicio inválido.")


TokenGuard = Depends(require_token)


def _row_to_metadata(row: dict) -> FileMetadata:
    return FileMetadata(
        fileId=str(row["id"]),
        originalName=row["original_name"],
        contentType=row["content_type"],
        sizeBytes=int(row["size_bytes"]),
        sha256=row["sha256"],
        createdAt=row["created_at"].isoformat(),
    )


def _parse_file_id(raw: str) -> uuid.UUID:
    try:
        return uuid.UUID(raw)
    except (ValueError, AttributeError) as exc:
        raise ApiError(
            400, "VALIDATION_ERROR", "Identificador de archivo inválido.", "fileId"
        ) from exc


async def _read_limited(upload: UploadFile, limit: int) -> bytes:
    """Lee como máximo `limit` bytes; si se excede, corta y devuelve 413."""

    buffer = bytearray()
    while True:
        chunk = await upload.read(64 * 1024)
        if not chunk:
            break
        buffer.extend(chunk)
        if len(buffer) > limit:
            raise ApiError(
                413,
                "PAYLOAD_TOO_LARGE",
                "El archivo excede el tamaño máximo.",
                "file",
            )
    if not buffer:
        raise ApiError(400, "VALIDATION_ERROR", "El archivo está vacío.", "file")
    return bytes(buffer)


@app.get("/health", response_model=HealthResponse)
async def health(request: Request) -> JSONResponse:
    pool = request.app.state.pool
    storage: FileStorage = request.app.state.storage
    database = "ok"
    disk = "ok"
    try:
        async with pool.connection() as conn:
            await conn.execute("SELECT 1")
    except Exception:  # noqa: BLE001 - el healthcheck debe reportar, no propagar
        database = "error"
    try:
        storage.ensure_ready()
    except OSError:
        disk = "error"

    status = "ok" if database == "ok" and disk == "ok" else "degraded"
    payload = HealthResponse(status=status, database=database, storage=disk)
    return JSONResponse(status_code=200 if status == "ok" else 503, content=payload.model_dump())


@app.post("/v1/files", response_model=FileMetadata, status_code=201)
async def upload_file(
    request: Request,
    _: Annotated[None, TokenGuard],
    file: Annotated[UploadFile, File(...)],
) -> FileMetadata:
    settings = request.app.state.settings
    storage: FileStorage = request.app.state.storage
    pool = request.app.state.pool

    data = await _read_limited(file, settings.docs_max_file_bytes)

    verdict = await scan(
        data,
        host=settings.clamav_host,
        port=settings.clamav_port,
        timeout_ms=settings.antivirus_timeout_ms,
    )
    if verdict == "infected":
        raise ApiError(
            422,
            "MALWARE_DETECTED",
            "El archivo contiene malware y no puede guardarse.",
            "file",
        )
    if verdict == "unavailable":
        raise ApiError(
            503,
            "ANTIVIRUS_UNAVAILABLE",
            "El servicio de análisis antivirus no está disponible.",
        )

    file_id = uuid.uuid4()
    relative_path = storage.write(file_id, data)
    digest = hashlib.sha256(data).hexdigest()
    original_name = (file.filename or f"{file_id}.bin").strip() or f"{file_id}.bin"
    content_type = (file.content_type or "application/octet-stream").strip()

    try:
        async with pool.connection() as conn:
            row = await (
                await conn.execute(
                    """
                    INSERT INTO documents
                      (id, original_name, content_type, size_bytes, sha256, storage_path)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    RETURNING id, original_name, content_type, size_bytes, sha256, created_at
                    """,
                    (
                        file_id,
                        original_name,
                        content_type,
                        len(data),
                        digest,
                        relative_path,
                    ),
                )
            ).fetchone()
    except Exception:
        storage.delete(relative_path)
        raise

    return _row_to_metadata(row)


@app.get("/v1/files/{file_id}")
async def download_file(
    request: Request,
    file_id: str,
    _: Annotated[None, TokenGuard],
) -> FileResponse:
    parsed = _parse_file_id(file_id)
    storage: FileStorage = request.app.state.storage
    pool = request.app.state.pool

    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """
                SELECT original_name, content_type, storage_path
                FROM documents
                WHERE id = %s AND deleted_at IS NULL
                """,
                (parsed,),
            )
        ).fetchone()

    if not row:
        raise ApiError(404, "NOT_FOUND", "El archivo no existe.")

    try:
        path = storage.path(row["storage_path"])
    except StorageError as exc:
        raise ApiError(
            404, "FILE_UNAVAILABLE", "El archivo físico no está disponible."
        ) from exc

    return FileResponse(
        path,
        media_type=row["content_type"],
        filename=row["original_name"],
        content_disposition_type="attachment",
        headers={"Cache-Control": "no-store"},
    )


@app.delete("/v1/files/{file_id}", status_code=204)
async def delete_file(
    request: Request,
    file_id: str,
    _: Annotated[None, TokenGuard],
) -> None:
    parsed = _parse_file_id(file_id)
    storage: FileStorage = request.app.state.storage
    pool = request.app.state.pool

    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """
                UPDATE documents
                SET deleted_at = now()
                WHERE id = %s AND deleted_at IS NULL
                RETURNING storage_path
                """,
                (parsed,),
            )
        ).fetchone()

    # Idempotente: borrar dos veces (o un id inexistente) no es un error.
    if row:
        storage.delete(row["storage_path"])


def run() -> None:
    import asyncio
    import sys

    import uvicorn

    settings = get_settings()
    config = uvicorn.Config(
        "app.main:app",
        host=settings.docs_service_host,
        port=settings.docs_service_port,
        log_level=settings.log_level.lower(),
    )
    server = uvicorn.Server(config)

    if sys.platform == "win32":
        # psycopg async no soporta ProactorEventLoop (el default de uvicorn
        # en Windows). Se arranca uvicorn sobre un SelectorEventLoop.
        asyncio.run(server.serve(), loop_factory=asyncio.SelectorEventLoop)
    else:
        server.run()


if __name__ == "__main__":
    run()
