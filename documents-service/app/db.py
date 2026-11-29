"""Conexión a Postgres y creación idempotente de la tabla `documents`."""

from __future__ import annotations

import logging

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

log = logging.getLogger(__name__)

SCHEMA_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS documents (
      id            uuid PRIMARY KEY,
      original_name text NOT NULL,
      content_type  text NOT NULL,
      size_bytes    bigint NOT NULL,
      sha256        text NOT NULL,
      storage_path  text NOT NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      deleted_at    timestamptz
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS documents_sha256_idx
      ON documents (sha256)
    """,
    """
    CREATE INDEX IF NOT EXISTS documents_created_at_idx
      ON documents (created_at DESC)
    """,
]


async def create_pool(database_url: str) -> AsyncConnectionPool:
    conninfo = database_url
    if "connect_timeout=" not in conninfo:
        separator = "&" if "?" in conninfo else "?"
        conninfo = f"{conninfo}{separator}connect_timeout=10"

    pool = AsyncConnectionPool(
        conninfo=conninfo,
        min_size=1,
        max_size=5,
        open=False,
        kwargs={"row_factory": dict_row},
    )
    await pool.open()
    await pool.wait(timeout=45)
    return pool


async def init_schema(pool: AsyncConnectionPool) -> None:
    async with pool.connection() as conn:
        for statement in SCHEMA_STATEMENTS:
            async with conn.transaction():
                await conn.execute(statement)
        log.info("Esquema de documents-service listo.")
