from __future__ import annotations

import pytest

from app import antivirus


class FakeSocket:
    def __init__(self, response: bytes):
        self.response = response
        self.sent = bytearray()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def settimeout(self, _timeout):
        return None

    def sendall(self, data: bytes):
        self.sent.extend(data)

    def recv(self, _size: int):
        chunk, self.response = self.response, b""
        return chunk


def test_clean_verdict(monkeypatch):
    monkeypatch.setattr(
        antivirus.socket,
        "create_connection",
        lambda *_args, **_kwargs: FakeSocket(b"stream: OK\0"),
    )
    assert antivirus.scan_stream(b"datos", host="clamav", port=3310, timeout_s=1) == "clean"


def test_infected_verdict(monkeypatch):
    monkeypatch.setattr(
        antivirus.socket,
        "create_connection",
        lambda *_args, **_kwargs: FakeSocket(b"stream: x.pdf: Eicar-Test FOUND\0"),
    )
    assert antivirus.scan_stream(b"datos", host="clamav", port=3310, timeout_s=1) == "infected"


def test_unavailable_on_network_error(monkeypatch):
    def boom(*_args, **_kwargs):
        raise OSError("sin conexión")

    monkeypatch.setattr(antivirus.socket, "create_connection", boom)
    assert antivirus.scan_stream(b"datos", host="clamav", port=3310, timeout_s=1) == "unavailable"


def test_unavailable_on_timeout(monkeypatch):
    def boom(*_args, **_kwargs):
        raise TimeoutError("timeout")

    monkeypatch.setattr(antivirus.socket, "create_connection", boom)
    assert antivirus.scan_stream(b"datos", host="clamav", port=3310, timeout_s=1) == "unavailable"


def test_unavailable_on_unexpected_response(monkeypatch):
    monkeypatch.setattr(
        antivirus.socket,
        "create_connection",
        lambda *_args, **_kwargs: FakeSocket(b"stream: Error: algo\0"),
    )
    assert antivirus.scan_stream(b"datos", host="clamav", port=3310, timeout_s=1) == "unavailable"


def test_instream_frames_are_length_prefixed(monkeypatch):
    fake = FakeSocket(b"stream: OK\0")
    monkeypatch.setattr(
        antivirus.socket, "create_connection", lambda *_args, **_kwargs: fake
    )
    antivirus.scan_stream(b"abc", host="clamav", port=3310, timeout_s=1)

    sent = bytes(fake.sent)
    assert sent.startswith(b"zINSTREAM\0")
    assert b"\x00\x00\x00\x03abc" in sent
    assert sent.endswith(b"\x00\x00\x00\x00")


@pytest.mark.asyncio
async def test_scan_runs_in_thread(monkeypatch):
    monkeypatch.setattr(antivirus, "scan_stream", lambda *_args, **_kwargs: "clean")
    assert (
        await antivirus.scan(b"datos", host="clamav", port=3310, timeout_ms=1000)
        == "clean"
    )
