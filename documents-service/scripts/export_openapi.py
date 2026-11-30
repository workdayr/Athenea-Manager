"""Exporta el contrato OpenAPI del documents-service a docs/api/.

Uso (desde documents-service/):
    uv run python -m scripts.export_openapi

El JSON se versiona en el repositorio y CI comprueba que no cambie sin
actualizar el contrato.
"""

from __future__ import annotations

import json
from pathlib import Path

from app.main import app

OUTPUT = (
    Path(__file__).resolve().parents[2]
    / "docs"
    / "api"
    / "documents-service.openapi.json"
)


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    spec = app.openapi()
    OUTPUT.write_text(
        json.dumps(spec, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"OpenAPI escrito en {OUTPUT}")


if __name__ == "__main__":
    main()
