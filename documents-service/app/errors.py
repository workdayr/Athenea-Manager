"""Contrato de error comun del documents-service (F4 / SOA).

Cuerpo de error REST, identico al del backend y ai-service:

    {"code": "MALWARE_DETECTED", "message": "...", "field": null,
     "requestId": "..."}

El `requestId` tambien viaja en la cabecera `X-Request-Id`.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

log = logging.getLogger("athenea.documents.errors")

DEFAULT_CODES: dict[int, str] = {
    400: "VALIDATION_ERROR",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    413: "PAYLOAD_TOO_LARGE",
    415: "UNSUPPORTED_MEDIA_TYPE",
    422: "UNPROCESSABLE_ENTITY",
    429: "RATE_LIMITED",
    500: "INTERNAL_ERROR",
    502: "UPSTREAM_ERROR",
    503: "SERVICE_UNAVAILABLE",
    504: "UPSTREAM_TIMEOUT",
}

MAX_REQUEST_ID_LENGTH = 128


class ApiError(StarletteHTTPException):
    """HTTPException con codigo de negocio estable."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        field: str | None = None,
    ) -> None:
        super().__init__(status_code=status_code, detail=message)
        self.code = code
        self.field = field


def default_error_code(status: int) -> str:
    return DEFAULT_CODES.get(status, "INTERNAL_ERROR")


def get_request_id(request: Request) -> str:
    request_id = getattr(request.state, "request_id", None)
    if not isinstance(request_id, str) or not request_id:
        request_id = uuid.uuid4().hex
        request.state.request_id = request_id
    return request_id


def error_body(
    code: str,
    message: str,
    request_id: str,
    field: str | None = None,
) -> dict[str, Any]:
    return {
        "code": code,
        "message": message,
        "field": field,
        "requestId": request_id,
    }


class RequestIdMiddleware(BaseHTTPMiddleware):
    """Propaga o genera `X-Request-Id` en cada peticion."""

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        incoming = request.headers.get("x-request-id")
        if incoming and 8 <= len(incoming) <= MAX_REQUEST_ID_LENGTH:
            request_id = incoming
        else:
            request_id = uuid.uuid4().hex
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-Id"] = request_id
        return response


async def http_exception_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    code = getattr(exc, "code", None) or default_error_code(exc.status_code)
    message = exc.detail if isinstance(exc.detail, str) else "Error en la peticion."
    field = getattr(exc, "field", None)
    return JSONResponse(
        status_code=exc.status_code,
        content=error_body(code, message, get_request_id(request), field),
        headers=exc.headers,
    )


async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    errors = exc.errors()
    first = errors[0] if errors else {}
    location = [
        str(part) for part in first.get("loc", ()) if part not in ("body", "query", "path")
    ]
    return JSONResponse(
        status_code=422,
        content=error_body(
            "VALIDATION_ERROR",
            str(first.get("msg") or "Datos invalidos."),
            get_request_id(request),
            ".".join(location) or None,
        ),
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception("Error no controlado en %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content=error_body(
            "INTERNAL_ERROR",
            "Error interno del servicio.",
            get_request_id(request),
        ),
    )


def install_error_handlers(app: FastAPI) -> None:
    """Registra middleware y handlers del contrato comun."""
    app.add_middleware(RequestIdMiddleware)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)
