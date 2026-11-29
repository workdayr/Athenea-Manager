"""Cliente clamd INSTREAM para el antivirus del documents-service.

Protocolo (resumido):
  conectar a clamd:3310
  enviar `zINSTREAM\\0`
  enviar bloques `<uint32 BE tamaño><bytes>` y terminar con tamaño 0
  leer la respuesta terminada en `\\0`:
    `stream: OK`                       -> limpio
    `stream: <archivo>: <virus> FOUND` -> infectado
    `stream: Error: ...`               -> no se pudo analizar

Fail closed: cualquier timeout, error de red o respuesta inesperada se trata
como `unavailable` y la subida se rechaza. Nunca se guarda un archivo sin
veredicto del antivirus.
"""

from __future__ import annotations

import asyncio
import socket
import struct
from typing import Literal

ScanResult = Literal["clean", "infected", "unavailable"]

CHUNK_SIZE = 64 * 1024


def scan_stream(
    data: bytes,
    *,
    host: str,
    port: int,
    timeout_s: float,
) -> ScanResult:
    """Escanea `data` contra clamd de forma bloqueante (se llama en un hilo)."""

    try:
        with socket.create_connection((host, port), timeout=timeout_s) as sock:
            sock.settimeout(timeout_s)
            sock.sendall(b"zINSTREAM\0")
            for offset in range(0, len(data), CHUNK_SIZE):
                block = data[offset : offset + CHUNK_SIZE]
                sock.sendall(struct.pack("!I", len(block)) + block)
            sock.sendall(struct.pack("!I", 0))

            response = bytearray()
            while True:
                chunk = sock.recv(4096)
                if not chunk:
                    break
                response.extend(chunk)
                if b"\0" in chunk or b"\n" in chunk:
                    break
    except (TimeoutError, OSError):
        return "unavailable"

    verdict = response.decode("utf-8", errors="replace").strip("\0\r\n ")
    if verdict.endswith("OK"):
        return "clean"
    if verdict.endswith("FOUND"):
        return "infected"
    return "unavailable"


async def scan(
    data: bytes,
    *,
    host: str,
    port: int,
    timeout_ms: int,
) -> ScanResult:
    timeout_s = max(0.1, timeout_ms / 1000)
    return await asyncio.to_thread(
        scan_stream,
        data,
        host=host,
        port=port,
        timeout_s=timeout_s,
    )
