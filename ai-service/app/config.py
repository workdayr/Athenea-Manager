from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración del microservicio, leída de variables de entorno o .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Base de datos PROPIEDAD del ai-service (no la del backend).
    ai_database_url: str

    ollama_base_url: str = "http://127.0.0.1:11434"
    ai_chat_model: str = "qwen3:8b"
    ai_embedding_model: str = "qwen3-embedding:0.6b"
    ai_embedding_dim: int = 1024

    ai_top_k: int = 4
    ai_min_similarity: float = 0.35
    ai_max_tokens: int = 400
    ai_context_length: int = 8192
    ai_temperature: float = 0.1
    ai_request_timeout_s: float = 90.0

    ai_chunk_size: int = 1000
    ai_chunk_overlap: int = 150
    ai_embed_batch_size: int = 16

    # Orígenes permitidos para `contentUrl`. Evita que un token comprometido
    # convierta al ai-service en un proxy hacia la red interna (SSRF).
    ai_content_allowed_origins: str = (
        "http://api:3001,http://localhost:3001,http://127.0.0.1:3001"
    )
    ai_content_timeout_s: float = 60.0

    ai_service_host: str = "0.0.0.0"
    ai_service_port: int = 8010
    ai_service_token: str
    # Consultas por usuario y minuto. 0 desactiva el límite.
    ai_rate_limit_per_minute: int = 12

    log_level: str = "INFO"

    @property
    def allowed_content_origins(self) -> list[str]:
        """Orígenes normalizados (sin barra final) permitidos para `contentUrl`."""
        return [
            origin.strip().rstrip("/")
            for origin in self.ai_content_allowed_origins.split(",")
            if origin.strip()
        ]


@lru_cache
def get_settings() -> Settings:
    return Settings()
