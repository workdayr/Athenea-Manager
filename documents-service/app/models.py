"""Modelos de respuesta del documents-service."""

from __future__ import annotations

from pydantic import BaseModel


class FileMetadata(BaseModel):
    fileId: str
    originalName: str
    contentType: str
    sizeBytes: int
    sha256: str
    createdAt: str


class HealthResponse(BaseModel):
    status: str
    database: str
    storage: str
