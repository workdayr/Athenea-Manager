from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.errors import ApiError, install_error_handlers


def build_app() -> FastAPI:
    app = FastAPI()
    install_error_handlers(app)

    @app.get("/boom")
    async def boom() -> None:
        raise ApiError(422, "MALWARE_DETECTED", "Archivo infectado.", "file")

    @app.get("/needs-id")
    async def needs_id(value: int) -> dict[str, int]:
        return {"value": value}

    @app.get("/crash")
    async def crash() -> None:
        raise RuntimeError("password=secreto")

    return app


def test_error_envelope_and_request_id() -> None:
    client = TestClient(build_app(), raise_server_exceptions=False)
    response = client.get("/boom", headers={"X-Request-Id": "req-12345678"})

    assert response.status_code == 422
    assert response.json() == {
        "code": "MALWARE_DETECTED",
        "message": "Archivo infectado.",
        "field": "file",
        "requestId": "req-12345678",
    }
    assert response.headers["X-Request-Id"] == "req-12345678"


def test_generates_request_id_when_missing() -> None:
    client = TestClient(build_app(), raise_server_exceptions=False)
    response = client.get("/boom")

    assert response.status_code == 422
    assert response.headers["X-Request-Id"]
    assert response.json()["requestId"] == response.headers["X-Request-Id"]


def test_validation_error_uses_common_contract() -> None:
    client = TestClient(build_app(), raise_server_exceptions=False)
    response = client.get("/needs-id?value=no-es-numero")

    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert body["field"] == "value"
    assert body["requestId"]


def test_unknown_route_is_not_found() -> None:
    client = TestClient(build_app(), raise_server_exceptions=False)
    response = client.get("/no-existe")

    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"


def test_unhandled_error_hides_details() -> None:
    client = TestClient(build_app(), raise_server_exceptions=False)
    response = client.get("/crash")

    assert response.status_code == 500
    body = response.json()
    assert body["code"] == "INTERNAL_ERROR"
    assert "secreto" not in response.text
