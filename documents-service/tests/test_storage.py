from __future__ import annotations

import uuid

import pytest

from app.storage import FileStorage, StorageError


def test_write_read_delete(tmp_path):
    storage = FileStorage(str(tmp_path))
    storage.ensure_ready()
    file_id = uuid.uuid4()

    relative = storage.write(file_id, b"%PDF-1.7 contenido")
    assert relative == f"{str(file_id)[0:2]}/{str(file_id)[2:4]}/{file_id}"
    assert storage.read(relative) == b"%PDF-1.7 contenido"
    assert storage.path(relative).is_file()

    storage.delete(relative)
    with pytest.raises(StorageError):
        storage.read(relative)


def test_delete_is_idempotent(tmp_path):
    storage = FileStorage(str(tmp_path))
    storage.ensure_ready()
    storage.delete(f"aa/bb/{uuid.uuid4()}")


def test_rejects_path_outside_base(tmp_path):
    storage = FileStorage(str(tmp_path))
    with pytest.raises(StorageError):
        storage.absolute_path("../fuera.pdf")


def test_write_is_atomic(tmp_path):
    storage = FileStorage(str(tmp_path))
    file_id = uuid.uuid4()
    storage.write(file_id, b"primero")
    relative = storage.write(file_id, b"segundo")
    assert storage.read(relative) == b"segundo"
    leftovers = [p for p in tmp_path.rglob(".tmp-*")]
    assert leftovers == []
