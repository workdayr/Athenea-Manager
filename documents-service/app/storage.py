"""Almacenamiento local de archivos, aislado por UUID y sin nombres del usuario.

El nombre original nunca se usa como ruta: se guarda en la BD para la
descarga. En disco cada archivo vive en un shard derivado de su UUID, de modo
que un directorio no acumula millones de entradas.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path


class StorageError(RuntimeError):
    """El archivo no existe o queda fuera del directorio permitido."""


class FileStorage:
    def __init__(self, base_dir: str) -> None:
        self.base = Path(base_dir).resolve()

    def ensure_ready(self) -> None:
        self.base.mkdir(parents=True, exist_ok=True)
        probe = self.base / ".write-probe"
        probe.write_bytes(b"ok")
        probe.unlink()

    def relative_path(self, file_id: uuid.UUID) -> str:
        raw = str(file_id)
        return f"{raw[0:2]}/{raw[2:4]}/{raw}"

    def absolute_path(self, relative_path: str) -> Path:
        candidate = (self.base / relative_path).resolve()
        if candidate != self.base and not str(candidate).startswith(
            f"{self.base}{os.sep}"
        ):
            raise StorageError("La ruta del archivo queda fuera del almacenamiento.")
        return candidate

    def write(self, file_id: uuid.UUID, data: bytes) -> str:
        relative = self.relative_path(file_id)
        target = self.absolute_path(relative)
        target.parent.mkdir(parents=True, exist_ok=True)

        # Escritura atómica: si el proceso muere a medias, no queda un archivo
        # truncado con el UUID definitivo.
        handle, temp_name = tempfile.mkstemp(dir=target.parent, prefix=".tmp-")
        try:
            with os.fdopen(handle, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp_name, target)
        except Exception:
            try:
                os.unlink(temp_name)
            except OSError:
                pass
            raise
        return relative

    def read(self, relative_path: str) -> bytes:
        target = self.absolute_path(relative_path)
        try:
            return target.read_bytes()
        except FileNotFoundError as exc:
            raise StorageError("El archivo físico no está disponible.") from exc

    def path(self, relative_path: str) -> Path:
        target = self.absolute_path(relative_path)
        if not target.is_file():
            raise StorageError("El archivo físico no está disponible.")
        return target

    def delete(self, relative_path: str) -> None:
        try:
            target = self.absolute_path(relative_path)
        except StorageError:
            return
        try:
            target.unlink()
        except FileNotFoundError:
            return
