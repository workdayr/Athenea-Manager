# ---------- Runtime ----------
# F3 / SOA: imagen propia del documents-service. No comparte volumen ni BD con
# el backend: recibe los archivos por HTTP, los escanea con clamd y los guarda
# en su propio volumen.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

WORKDIR /app

# Binario de uv para instalar exactamente lo que fija uv.lock.
COPY --from=ghcr.io/astral-sh/uv:0.11.11 /uv /uvx /bin/

# Capa de dependencias: solo se invalida si cambian pyproject.toml o uv.lock.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

COPY app ./app

ENV PATH="/app/.venv/bin:$PATH"

RUN useradd --create-home --uid 10001 athenea \
    && mkdir -p /data/documents \
    && chown -R athenea:athenea /data
USER athenea

EXPOSE 8020
CMD ["python", "-m", "app.main"]
