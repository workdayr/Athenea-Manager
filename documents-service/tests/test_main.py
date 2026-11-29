from __future__ import annotations

import io
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from starlette.datastructures import UploadFile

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
    with pytest.raises(HTTPException) as missing:
        require_token(_request("secreto"), None)
    assert missing.value.status_code == 401

    with pytest.raises(HTTPException) as wrong:
        require_token(_request("secreto"), "otro")
    assert wrong.value.status_code == 401


def test_parse_file_id_rejects_garbage():
    with pytest.raises(HTTPException) as error:
        _parse_file_id("no-es-uuid")
    assert error.value.status_code == 400


@pytest.mark.asyncio
async def test_read_limited_rejects_empty_and_oversized():
    empty = UploadFile(filename="vacio.pdf", file=io.BytesIO(b""))
    with pytest.raises(HTTPException) as empty_error:
        await _read_limited(empty, 1024)
    assert empty_error.value.status_code == 400

    big = UploadFile(filename="grande.pdf", file=io.BytesIO(b"x" * 2048))
    with pytest.raises(HTTPException) as big_error:
        await _read_limited(big, 1024)
    assert big_error.value.status_code == 413


@pytest.mark.asyncio
async def test_read_limited_returns_content():
    upload = UploadFile(filename="ok.pdf", file=io.BytesIO(b"%PDF-1.7"))
    assert await _read_limited(upload, 1024) == b"%PDF-1.7"
