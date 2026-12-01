"""Pruebas unitarias de las utilidades de texto, permisos y contenido.

No tocan Postgres ni Ollama: validan las funciones puras que usa el
microservicio para trocear documentos, normalizar permisos y aceptar
URLs de contenido.
"""

from __future__ import annotations

from app.content import validate_content_url
from app.ingest import chunk_text, normalize_roles


def test_chunk_text_splits_long_text_and_respects_size() -> None:
    text = "Primer párrafo de prueba. " * 40
    chunks = chunk_text(text, size=200, overlap=20)

    assert chunks
    assert all(len(chunk) <= 200 for chunk in chunks)
    assert "Primer párrafo" in chunks[0]


def test_chunk_text_ignores_blank_content() -> None:
    assert chunk_text("   \n\n  ", size=1000, overlap=150) == []


def test_normalize_roles_maps_aliases_and_drops_unknown() -> None:
    assert normalize_roles(["ADMIN", "PI", "desconocido"]) == [
        "ADMINISTRATOR",
        "PRINCIPAL_INVESTIGATOR",
    ]


def test_validate_content_url_allows_only_configured_origins() -> None:
    origins = ["http://api:3001", "http://localhost:3001"]

    assert validate_content_url(
        "http://api:3001/internal/ai/documents/project_document/1/content",
        origins,
    )
    assert not validate_content_url("http://evil.internal/x", origins)
    assert not validate_content_url("file:///etc/passwd", origins)
