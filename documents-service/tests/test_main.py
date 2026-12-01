from __future__ import annotations

import io
from types import SimpleNamespace

import pytest
from starlette.datastructures import UploadFile

from app.errors import ApiError
from app.main import _parse_file_id, _read_limited, require_token


def _request(token: str) -> SimpleNamespace:
    return SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(
                settings=SimpleNamespace(docs_service_token=token),
            )
        )
    )


def test_require_token_accepts_matching_token():
    require_token(_request("secreto"), "secreto")


def test_require_token_rejects_missing_or_wrong():
    with pytest.raises(ApiError) as missing:
        require_token(_request("secreto"), None)
    assert missing.value.status_code == 401
    assert missing.value.code == "UNAUTHORIZED"

    with pytest.raises(ApiError) as wrong:
        require_token(_request("secreto"), "otro")
    assert wrong.value.status_code == 401
    assert wrong.value.code == "UNAUTHORIZED"


def test_parse_file_id_rejects_garbage():
    with pytest.raises(ApiError) as error:
        _parse_file_id("no-es-uuid")
    assert error.value.status_code == 400
    assert error.value.code == "VALIDATION_ERROR"
    assert error.value.field == "fileId"


@pytest.mark.asyncio
async def test_read_limited_rejects_empty_and_oversized():
    empty = UploadFile(filename="vacio.pdf", file=io.BytesIO(b""))
    with pytest.raises(ApiError) as empty_error:
        await _read_limited(empty, 1024)
    assert empty_error.value.status_code == 400
    assert empty_error.value.code == "VALIDATION_ERROR"

    big = UploadFile(filename="grande.pdf", file=io.BytesIO(b"x" * 2048))
    with pytest.raises(ApiError) as big_error:
        await _read_limited(big, 1024)
    assert big_error.value.status_code == 413
    assert big_error.value.code == "PAYLOAD_TOO_LARGE"
    assert big_error.value.field == "file"


@pytest.mark.asyncio
async def test_read_limited_returns_content():
    upload = UploadFile(filename="ok.pdf", file=io.BytesIO(b"%PDF-1.7"))
    assert await _read_limited(upload, 1024) == b"%PDF-1.7"
