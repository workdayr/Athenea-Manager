"""Pruebas unitarias de las utilidades de texto e ingesta.

No tocan Postgres ni Ollama: validan las funciones puras que usa el
microservicio para trocear documentos y normalizar permisos.
"""

from __future__ import annotations

from pathlib import Path

from app.ingest import chunk_text, normalize_roles
from app.project_ingest import resolve_path, visibility_config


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


def test_visibility_config_for_shared_and_team_documents() -> None:
    assert visibility_config("Shared_with_administration") == (
        "shared",
        ["COORDINATOR", "ADMINISTRATOR", "COMMITTEE"],
    )
    assert visibility_config("Team_only") == ("team", [])


def test_resolve_path_rewrites_container_prefix() -> None:
    resolved = resolve_path("/app/uploads/proyecto/evidencia.pdf", "/data/uploads")
    assert resolved == Path("/data/uploads/proyecto/evidencia.pdf")
