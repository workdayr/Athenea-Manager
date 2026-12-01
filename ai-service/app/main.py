"""API HTTP del microservicio RAG de Athenea Manager.

Endpoints:
  GET    /health                              estado del servicio
  POST   /v1/query                            consulta RAG con alcance autorizado
  POST   /v1/index                            indexa/reindexa una fuente
  DELETE /v1/index/{sourceType}/{sourceId}    elimina los fragmentos de una fuente

Autenticación servicio-a-servicio: cabecera `X-AI-Token`.

El servicio solo escribe en su propia base de datos (`AI_DATABASE_URL`).
El contenido de los documentos de proyecto se descarga por HTTP desde el
servicio que lo posee (hoy el backend; en F3, `documents-service`).
"""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from typing import Annotated, Any

import httpx
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyHeader

from .config import Settings, get_settings
from .content import extract_pdf_text, fetch_content, validate_content_url
from .db import create_pool, init_schema
from .errors import ApiError, error_body, get_request_id, install_error_handlers
from .factory import build_ollama
from .generation import BLOCKED_TEXT, generate_answer, is_injection, refusal
from .ingest import IndexSource, delete_source, index_source
from .models import (
    DeleteResponse,
    IndexRequest,
    IndexResponse,
    QueryRequest,
    QueryResponse,
    SourceType,
)
from .ollama import OllamaError
from .retrieval import retrieve

log = logging.getLogger("athenea.ai")

BUCKETS: dict[str, deque[float]] = defaultdict(deque)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

    pool = await create_pool(settings.ai_database_url)
    schema_ready = True
    try:
        await init_schema(pool, settings.ai_embedding_dim)
    except Exception as exc:  # noqa: BLE001 - se reporta en /health
        schema_ready = False
        log.error("No se pudo preparar el esquema ai: %s", exc)

    ollama = build_ollama(settings)
    app.state.settings = settings
    app.state.pool = pool
    app.state.ollama = ollama
    app.state.schema_ready = schema_ready

    log.info(
        "ai-service listo en %s:%s (chat=%s, embeddings=%s, dim=%s)",
        settings.ai_service_host,
        settings.ai_service_port,
        settings.ai_chat_model,
        settings.ai_embedding_model,
        settings.ai_embedding_dim,
    )

    try:
        yield
    finally:
        await ollama.aclose()
        await pool.close()


app = FastAPI(
    title="Athenea AI Service",
    description="RAG local sobre documentos institucionales y de proyecto autorizados.",
    version="0.2.0",
    lifespan=lifespan,
    openapi_url="/v1/openapi.json",
    docs_url=None,
    redoc_url=None,
)
install_error_handlers(app)


ai_token_header = APIKeyHeader(name="X-AI-Token", auto_error=False)


def require_token(
    request: Request,
    x_ai_token: Annotated[str | None, Depends(ai_token_header)] = None,
) -> None:
    expected: str = request.app.state.settings.ai_service_token
    if not x_ai_token or not secrets.compare_digest(x_ai_token, expected):
        raise ApiError(401, "UNAUTHORIZED", "Token de servicio inválido.")


def enforce_rate_limit(request: Request, key: str) -> None:
    settings: Settings = request.app.state.settings
    limit = settings.ai_rate_limit_per_minute
    if limit <= 0:
        return

    bucket = BUCKETS[key]
    now = time.monotonic()
    while bucket and now - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= limit:
        raise ApiError(
            429,
            "RATE_LIMITED",
            "Demasiadas consultas en poco tiempo. Intenta de nuevo en un minuto.",
        )
    bucket.append(now)


@app.exception_handler(OllamaError)
async def ollama_error_handler(request: Request, exc: OllamaError) -> JSONResponse:
    log.error("Fallo de Ollama: %s", exc)
    return JSONResponse(
        status_code=503,
        content=error_body(
            "OLLAMA_UNAVAILABLE",
            "El modelo local no está disponible. Revisa Ollama.",
            get_request_id(request),
        ),
    )


@app.get("/health")
async def health(request: Request) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    ollama = request.app.state.ollama
    pool = request.app.state.pool

    ollama_ok = await ollama.ping()
    models = await ollama.list_models() if ollama_ok else []
    chunk_count: int | None = None

    if request.app.state.schema_ready:
        try:
            async with pool.connection() as conn, conn.cursor() as cur:
                await cur.execute("SELECT count(*) AS total FROM ai.chunks")
                row = await cur.fetchone()
                chunk_count = int(row["total"]) if row else 0
        except Exception as exc:  # noqa: BLE001 - health no debe romperse
            log.warning("No se pudo contar ai.chunks: %s", exc)

    return {
        "status": "ok" if ollama_ok and request.app.state.schema_ready else "degraded",
        "ollama": ollama_ok,
        "schema": request.app.state.schema_ready,
        "chatModel": settings.ai_chat_model,
        "chatModelPresent": settings.ai_chat_model in models,
        "embeddingModel": settings.ai_embedding_model,
        "embeddingModelPresent": settings.ai_embedding_model in models,
        "chunks": chunk_count,
    }


@app.post(
    "/v1/query",
    response_model=QueryResponse,
    response_model_by_alias=True,
    dependencies=[Depends(require_token)],
)
async def query(payload: QueryRequest, request: Request) -> QueryResponse:
    enforce_rate_limit(request, f"query:{payload.scope.user_id}")

    if is_injection(payload.question):
        return refusal("blocked", BLOCKED_TEXT)

    settings: Settings = request.app.state.settings
    ollama = request.app.state.ollama
    pool = request.app.state.pool

    embedding = (await ollama.embed([payload.question]))[0]
    chunks = await retrieve(
        pool,
        embedding,
        payload.scope,
        top_k=payload.top_k or settings.ai_top_k,
        min_similarity=settings.ai_min_similarity,
    )

    if not chunks:
        return refusal("no_authorized_context")

    return await generate_answer(ollama, payload.question, payload.history, chunks)


@app.post(
    "/v1/index",
    response_model=IndexResponse,
    response_model_by_alias=True,
    dependencies=[Depends(require_token)],
)
async def index(payload: IndexRequest, request: Request) -> IndexResponse:
    """Indexa una fuente. El contenido llega en el body o por `contentUrl`."""

    enforce_rate_limit(request, "index")

    if not request.app.state.schema_ready:
        raise ApiError(503, "AI_SCHEMA_UNAVAILABLE", "El esquema ai no está disponible.")

    settings: Settings = request.app.state.settings
    ollama = request.app.state.ollama
    pool = request.app.state.pool

    content = payload.content
    if content is None:
        if not payload.content_url:
            raise ApiError(
                400,
                "VALIDATION_ERROR",
                "Indica `content` o `contentUrl`.",
                "contentUrl",
            )
        if not validate_content_url(
            payload.content_url,
            settings.allowed_content_origins,
        ):
            raise ApiError(
                400,
                "CONTENT_URL_NOT_ALLOWED",
                "El origen de `contentUrl` no está permitido.",
                "contentUrl",
            )
        try:
            data, content_type = await fetch_content(
                payload.content_url,
                settings.ai_service_token,
                settings.ai_content_timeout_s,
            )
        except httpx.HTTPError as exc:
            log.warning("No se pudo descargar %s: %s", payload.content_url, exc)
            raise ApiError(
                502,
                "CONTENT_UNAVAILABLE",
                "No se pudo obtener el contenido del documento.",
            ) from exc

        if payload.source_type == "project_document" or "pdf" in content_type:
            content = await asyncio.to_thread(extract_pdf_text, data)
        else:
            content = data.decode("utf-8", errors="replace")

    chunks = await index_source(
        pool,
        ollama,
        settings,
        IndexSource(
            source_type=payload.source_type,
            source_id=payload.source_id,
            project_id=payload.project_id,
            title=payload.title,
            document_type=payload.document_type,
            role_access=payload.role_access,
            visibility=payload.visibility,
            content=content,
        ),
    )

    return IndexResponse(
        sourceType=payload.source_type,
        sourceId=payload.source_id,
        chunks=chunks,
    )


@app.delete(
    "/v1/index/{source_type}/{source_id}",
    response_model=DeleteResponse,
    dependencies=[Depends(require_token)],
)
async def delete_index(
    source_type: SourceType,
    source_id: str,
    request: Request,
) -> DeleteResponse:
    """Elimina los fragmentos de una fuente. Idempotente."""

    enforce_rate_limit(request, "delete")

    if not request.app.state.schema_ready:
        raise ApiError(503, "AI_SCHEMA_UNAVAILABLE", "El esquema ai no está disponible.")

    deleted = await delete_source(
        request.app.state.pool,
        source_type,
        source_id,
    )
    return DeleteResponse(deleted=deleted)


def run() -> None:
    import asyncio
    import sys

    import uvicorn

    settings = get_settings()
    config = uvicorn.Config(
        "app.main:app",
        host=settings.ai_service_host,
        port=settings.ai_service_port,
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
