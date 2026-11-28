"""Obtención y extracción del contenido que se va a indexar.

El `ai-service` no lee archivos de otro servicio: recibe una URL interna
firmada/protegida, la descarga por HTTP y extrae el texto aquí.
"""

from __future__ import annotations

import logging
from io import BytesIO
from urllib.parse import urlparse

import httpx
from pypdf import PdfReader

log = logging.getLogger("athenea.content")


def validate_content_url(url: str, allowed_origins: list[str]) -> bool:
    """Solo permite orígenes declarados (defensa básica contra SSRF)."""

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    origin = f"{parsed.scheme}://{parsed.netloc}"
    return origin in allowed_origins


async def fetch_content(url: str, token: str, timeout_s: float) -> tuple[bytes, str]:
    """Descarga el contenido de `contentUrl` con el token de servicio."""

    async with httpx.AsyncClient(timeout=timeout_s, follow_redirects=False) as client:
        response = await client.get(url, headers={"X-AI-Token": token})
        response.raise_for_status()
        content_type = response.headers.get("content-type", "").lower()
        return response.content, content_type


def extract_pdf_text(data: bytes) -> str:
    reader = PdfReader(BytesIO(data))
    parts: list[str] = []
    for page in reader.pages:
        try:
            text = page.extract_text() or ""
        except Exception as exc:  # noqa: BLE001 - una página dañada no invalida el PDF
            log.warning("No se pudo extraer una página del PDF: %s", exc)
            continue
        if text.strip():
            parts.append(text.strip())
    return "\n\n".join(parts)
