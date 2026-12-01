"""Configuración del documents-service, leída de variables de entorno o .env."""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Parámetros del servicio. Ninguno apunta a la BD del backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Base de datos PROPIEDAD del documents-service (`athenea_docs`).
    docs_database_url: str

    # Token servicio-a-servicio (`X-Docs-Token`).
    docs_service_token: str

    # Almacenamiento PROPIEDAD del servicio. No comparte el volumen del backend.
    docs_storage_dir: str = "/data/documents"
    docs_max_file_bytes: int = 25 * 1024 * 1024

    # Antivirus clamd INSTREAM. Fail closed si no responde.
    clamav_host: str = "clamav"
    clamav_port: int = 3310
    antivirus_timeout_ms: int = 30_000

    docs_service_host: str = "0.0.0.0"
    docs_service_port: int = 8020

    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
