"""Contratos HTTP del microservicio (camelCase, compatibles con el frontend)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SourceType = Literal["institutional_document", "project_document"]
Visibility = Literal["institutional", "team", "shared"]


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class QueryScope(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    user_id: str = Field(alias="userId")
    role: str
    project_ids: list[int] = Field(default_factory=list, alias="projectIds")


class QueryRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    question: str = Field(min_length=1, max_length=2000)
    history: list[HistoryMessage] = Field(default_factory=list)
    scope: QueryScope
    top_k: int | None = Field(default=None, alias="topK", ge=1, le=10)


class Citation(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    project_id: int | None = Field(default=None, alias="projectId")
    document_id: str = Field(alias="documentId")
    document_title: str = Field(alias="documentTitle")
    document_type: str = Field(alias="documentType")
    section: str | None = None
    page: int | None = None
    excerpt: str


class QueryResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    answer: str
    grounded: bool
    refusal_reason: str | None = Field(default=None, alias="refusalReason")
    citations: list[Citation] = Field(default_factory=list)


class IndexRequest(BaseModel):
    """Documento que el backend (u otro servicio) pide indexar.

    El contenido puede venir en `content` (texto ya extraído) o en
    `contentUrl` (PDF servido por el servicio dueño del archivo). El
    `ai-service` nunca lee tablas ni volúmenes de otro servicio.
    """

    model_config = ConfigDict(populate_by_name=True)

    source_type: SourceType = Field(alias="sourceType")
    source_id: str = Field(alias="sourceId", min_length=1, max_length=100)
    project_id: int | None = Field(default=None, alias="projectId")
    title: str = Field(min_length=1, max_length=500)
    document_type: str = Field(alias="documentType", min_length=1, max_length=120)
    visibility: Visibility = "team"
    role_access: list[str] = Field(default_factory=list, alias="roleAccess")
    content: str | None = None
    content_url: str | None = Field(default=None, alias="contentUrl")


class IndexResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    source_type: str = Field(alias="sourceType")
    source_id: str = Field(alias="sourceId")
    chunks: int


class DeleteResponse(BaseModel):
    deleted: int
