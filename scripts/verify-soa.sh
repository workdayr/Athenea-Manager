#!/usr/bin/env bash
#
# verify-soa.sh — verifica los criterios SOA de Athenea Manager.
#
# Uso:
#   bash scripts/verify-soa.sh --static   # comprobaciones rápidas (por defecto)
#   bash scripts/verify-soa.sh --full     # estáticas + contratos + pruebas
#   bash scripts/verify-soa.sh --live     # estáticas + stack levantado
#
# Requisitos: git, grep, curl y Docker CLI. `--full` requiere pnpm y uv.
# La salida es una línea PASS/FAIL/SKIP por comprobación; el código de salida
# es distinto de cero si alguna comprobación falla.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

MODE="--static"
case "${1:-}" in
  --static|"") MODE="--static" ;;
  --full) MODE="--full" ;;
  --live) MODE="--live" ;;
  --help|-h)
    sed -n '2,14p' "$0"
    exit 0
    ;;
  *)
    echo "Modo desconocido: $1" >&2
    echo "Usa --static, --full o --live." >&2
    exit 2
    ;;
esac

if [ ! -f docker-compose.yml ]; then
  echo "Ejecuta este script desde la raíz del repositorio." >&2
  exit 2
fi

PASS=0
FAIL=0
SKIP=0
CREATED_ENVS=()

cleanup() {
  local f
  for f in "${CREATED_ENVS[@]:-}"; do
    [ -n "$f" ] && rm -f "$f"
  done
}
trap cleanup EXIT

pass() {
  PASS=$((PASS + 1))
  printf 'PASS %s - %s\n' "$1" "$2"
}

fail() {
  FAIL=$((FAIL + 1))
  printf 'FAIL %s - %s\n' "$1" "$2"
}

skip() {
  SKIP=$((SKIP + 1))
  printf 'SKIP %s - %s\n' "$1" "$2"
}

run_cmd() {
  local id="$1" desc="$2" cmd="$3"
  local log
  log="$(mktemp)"
  if bash -c "$cmd" >"$log" 2>&1; then
    pass "$id" "$desc"
  else
    fail "$id" "$desc"
    echo "----- salida de $id -----"
    sed -n '1,60p' "$log"
    echo "--------------------------"
  fi
  rm -f "$log"
}

check() {
  local id="$1" desc="$2" cmd="$3"
  if bash -c "$cmd" >/dev/null 2>&1; then
    pass "$id" "$desc"
  else
    fail "$id" "$desc"
  fi
}

ensure_env_files() {
  local f
  for f in backend/.env backend/.env.prod frontend/.env ai-service/.env documents-service/.env; do
    if [ ! -f "$f" ]; then
      mkdir -p "$(dirname "$f")"
      : >"$f"
      CREATED_ENVS+=("$f")
    fi
  done
}

# ---------------------------------------------------------------------------
# Comprobaciones estáticas
# ---------------------------------------------------------------------------

run_static() {
  echo "== Comprobaciones estáticas =="

  check "S1" "Sin consultas cruzadas del ai-service" \
    "! grep -rEn --include='*.py' --exclude-dir='__pycache__' '\"Document\"|\"ProjectDocument\"' ai-service/app"

  check "S2" "Cada servicio declara su propia base de datos" \
    "grep -q 'ai_database_url' ai-service/app/config.py && grep -q 'docs_database_url' documents-service/app/config.py"

  check "S3" "Existe un Dockerfile por servicio" \
    "[ -f backend/Dockerfile ] && [ -f frontend/Dockerfile ] && [ -f ai-service/Dockerfile ] && [ -f documents-service/Dockerfile ]"

  check "S4" "Solo Caddy declara puertos en Compose" \
    "[ \"\$(awk '/^  [A-Za-z0-9_-]+:[[:space:]]*\$/{svc=\$1; sub(\":\", \"\", svc)} /^    ports:[[:space:]]*\$/{print svc}' docker-compose.yml | sort -u | tr '\\n' ' ')\" = 'caddy ' ]"

  check "S5" "Existen los contratos versionados" \
    "[ -f docs/api/backend.graphql ] && [ -f docs/api/backend.openapi.json ] && [ -f docs/api/ai-service.openapi.json ] && [ -f docs/api/documents-service.openapi.json ]"

  check "S6" "El CI define todos los jobs del stack" \
    "grep -q '^  backend:' .github/workflows/ci.yml && grep -q '^  frontend:' .github/workflows/ci.yml && grep -q '^  ai-service:' .github/workflows/ci.yml && grep -q '^  documents-service:' .github/workflows/ci.yml && grep -q '^  contracts:' .github/workflows/ci.yml && grep -q '^  compose:' .github/workflows/ci.yml && grep -q '^  docker-build:' .github/workflows/ci.yml && grep -q '^  soa-static:' .github/workflows/ci.yml"

  check "S7" "README, ADRs, matriz y backend sin plantilla" \
    "[ -f README.md ] && [ -f docs/adr/README.md ] && [ -f docs/adr/0001-objetivo-soa.md ] && [ -f docs/SOA-EVIDENCIA.md ] && ! grep -qi 'nestjs.com' backend/README.md"

  check "S8" "Artefactos de IA fuera de git" \
    "! git ls-files | grep -E '(^|/)(CLAUDE\\.md|AGENTS\\.md|\\.devin/|\\.claude/|\\.cursor/|\\.agents/|\\.windsurf/)'"

  if command -v docker >/dev/null 2>&1; then
    ensure_env_files
    run_cmd "S9" "Compose válido (base y producción)" \
      "docker compose -f docker-compose.yml config -q && docker compose -f docker-compose.yml -f docker-compose.prod.yml config -q"
  else
    skip "S9" "Compose válido (docker CLI no disponible)"
  fi

  check "S10" "docs/api sin cambios locales" \
    "[ -z \"\$(git status --porcelain docs/api)\" ]"
}

# ---------------------------------------------------------------------------
# Comprobaciones completas: contratos y pruebas
# ---------------------------------------------------------------------------

run_full() {
  echo "== Contratos y pruebas =="

  run_cmd "C1" "Exportadores de contratos" \
    "(cd backend && pnpm contracts:export) && (cd ai-service && uv run python -m scripts.export_openapi) && (cd documents-service && uv run python -m scripts.export_openapi)"

  check "C2" "Contratos sin deriva" \
    "[ -z \"\$(git status --porcelain docs/api)\" ]"

  run_cmd "T1" "Pruebas del backend" \
    "(cd backend && pnpm test)"

  run_cmd "T2" "Lint y build del frontend" \
    "(cd frontend && pnpm lint && pnpm build)"

  run_cmd "T3" "Ruff y pytest del ai-service" \
    "(cd ai-service && uv run ruff check . && uv run pytest -q)"

  run_cmd "T4" "Ruff y pytest del documents-service" \
    "(cd documents-service && uv run ruff check . && uv run pytest -q)"
}

# ---------------------------------------------------------------------------
# Comprobaciones vivas: stack levantado
# ---------------------------------------------------------------------------

run_live() {
  echo "== Comprobaciones vivas =="

  check "L1" "Servicios principales healthy" \
    "for s in api web ai documents caddy; do h=\$(docker compose ps --format '{{.Service}} {{.Health}}' | awk -v s=\"\$s\" '\$1==s {print \$2}'); [ \"\$h\" = 'healthy' ] || exit 1; done"

  check "L2" "Comunicación por la red interna" \
    "docker compose exec -T api node -e \"fetch('http://ai:8010/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\" && docker compose exec -T api node -e \"fetch('http://documents:8020/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""

  check "L3" "Caddy responde el liveness" \
    "[ \"\$(curl -sf http://localhost:8080/healthz)\" = 'ok' ]"

  check "L4" "Sin puertos internos publicados" \
    "for p in 3001 8010 8020 3310 5433; do if curl -s --max-time 2 \"http://localhost:\$p\" >/dev/null 2>&1; then echo \"puerto \$p responde\"; exit 1; fi; done"

  check "L5" "Contratos servidos por los servicios" \
    "docker compose exec -T ai python -c \"import urllib.request,sys; r=urllib.request.urlopen('http://127.0.0.1:8010/v1/openapi.json', timeout=10); sys.exit(0 if r.status == 200 else 1)\" && docker compose exec -T documents python -c \"import urllib.request,sys; r=urllib.request.urlopen('http://127.0.0.1:8020/v1/openapi.json', timeout=10); sys.exit(0 if r.status == 200 else 1)\""

  check "L6" "Caddy propaga X-Request-Id" \
    "curl -sI http://localhost:8080/ | grep -iq '^x-request-id:'"
}

# ---------------------------------------------------------------------------
# Ejecución
# ---------------------------------------------------------------------------

echo "verify-soa.sh — modo $MODE"
run_static

if [ "$MODE" = "--full" ]; then
  run_full
elif [ "$MODE" = "--live" ]; then
  run_live
fi

echo
echo "Resumen: $PASS PASS, $FAIL FAIL, $SKIP SKIP"

if [ "$FAIL" -gt 0 ]; then
  exit 1
fi
