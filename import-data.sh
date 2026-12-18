#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

MODE="auto"
ASSUME_YES=0
ARCHIVE_FILE=""
PG_DOCKER_IMAGE="${PG_DOCKER_IMAGE:-${PG_IMAGE:-pgvector/pgvector:pg18}}"

usage() {
  cat <<EOF
Usage: $0 [--mode auto|docker|local] [--pg-image <image>] [--yes] <context75-export-*.tar.gz>

Imports a Context75 data export archive (PostgreSQL database + uploaded files)
into either the running Docker Compose stack or a local PostgreSQL installation.

Options:
  --mode <auto|docker|local>  Target environment (default: auto-detect running Docker stack)
  --pg-image <image>          Docker image for psql in local mode (default: pgvector/pgvector:pg18)
  -y, --yes                   Skip confirmation prompt
  -h, --help                  Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --mode)
      MODE="${2:-}"
      shift 2
      ;;
    --pg-image)
      PG_DOCKER_IMAGE="${2:-}"
      shift 2
      ;;
    -y|--yes)
      ASSUME_YES=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      ARCHIVE_FILE="$1"
      shift
      ;;
  esac
done

if [ -z "$ARCHIVE_FILE" ]; then
  usage >&2
  exit 1
fi

if [ ! -f "$ARCHIVE_FILE" ]; then
  echo "Error: Archive file not found: $ARCHIVE_FILE" >&2
  exit 1
fi

if [ ! -f .env ]; then
  echo "Error: .env not found in $SCRIPT_DIR (run ./docker-deploy.sh first on a new server)." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

# Auto-detect Docker vs local PostgreSQL
if [ "$MODE" = "auto" ]; then
  if command -v docker >/dev/null 2>&1 && docker compose ps --status running --services 2>/dev/null | grep -qx "db"; then
    MODE="docker"
  else
    MODE="local"
  fi
fi

if [ "$MODE" != "docker" ] && [ "$MODE" != "local" ]; then
  echo "Error: --mode must be one of: auto, docker, local" >&2
  exit 1
fi

DB_USER="${DB_USER:-context75}"
DB_NAME="${DB_NAME:-context75}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

echo "[import] Extracting '$ARCHIVE_FILE'..."
tar -C "$WORK_DIR" -xzf "$ARCHIVE_FILE"

if [ ! -f "$WORK_DIR/database.sql" ]; then
  echo "Error: Invalid export archive (missing database.sql)." >&2
  exit 1
fi

if [ -f "$WORK_DIR/manifest.json" ]; then
  echo "[import] Archive manifest:"
  cat "$WORK_DIR/manifest.json"
fi

if [ "$ASSUME_YES" -ne 1 ]; then
  echo ""
  read -r -p "This will overwrite tables in database '${DB_NAME}' (${MODE}) and restore uploaded files. Continue? [y/N] " REPLY
  if [[ ! "$REPLY" =~ ^[Yy]$ ]]; then
    echo "[import] Aborted."
    exit 0
  fi
fi

# Strip unrelated TimescaleDB extension/catalog statements if exported from a TimescaleDB-enabled host
CLEAN_SQL="$WORK_DIR/database.clean.sql"
awk '
  /^COPY _timescaledb_/ { skip_copy=1; next }
  skip_copy && /^\\\.$/ { skip_copy=0; next }
  skip_copy { next }
  /timescaledb/ { next }
  { print }
' "$WORK_DIR/database.sql" > "$CLEAN_SQL"

echo "[import] Restoring PostgreSQL database '${DB_NAME}' (${MODE})..."
if [ "$MODE" = "docker" ]; then
  docker compose exec -T db psql -U "$DB_USER" -d "$DB_NAME" -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null
  docker compose exec -T db psql -v ON_ERROR_STOP=0 -U "$DB_USER" -d "$DB_NAME" < "$CLEAN_SQL"

  if [ -d "$WORK_DIR/uploads" ]; then
    echo "[import] Restoring uploaded files into Docker volume (/app/uploads)..."
    tar -C "$WORK_DIR/uploads" -cf - . | docker compose exec -T app tar -C /app/uploads -xf -
  fi

  echo "[import] Restarting app container to verify schema & migrations..."
  docker compose restart app
else
  if command -v docker >/dev/null 2>&1; then
    echo "[import] Using Docker image '${PG_DOCKER_IMAGE}' to run psql against ${DB_HOST}:${DB_PORT}..."
    docker run --rm --network host \
      -e PGPASSWORD="${DB_PASSWORD:-}" \
      "$PG_DOCKER_IMAGE" \
      psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
      -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null
    docker run --rm -i --network host \
      -e PGPASSWORD="${DB_PASSWORD:-}" \
      "$PG_DOCKER_IMAGE" \
      psql -v ON_ERROR_STOP=0 -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
      < "$CLEAN_SQL"
  elif command -v psql >/dev/null 2>&1; then
    PGPASSWORD="${DB_PASSWORD:-}" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
      -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null
    PGPASSWORD="${DB_PASSWORD:-}" psql -v ON_ERROR_STOP=0 -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
      < "$CLEAN_SQL"
  else
    echo "Error: Neither docker nor psql is installed on this host." >&2
    exit 1
  fi

  if [ -d "$WORK_DIR/uploads" ]; then
    echo "[import] Restoring uploaded files into server/uploads/..."
    mkdir -p "$SCRIPT_DIR/server/uploads"
    cp -a "$WORK_DIR/uploads/." "$SCRIPT_DIR/server/uploads/"
  fi
fi

echo "[import] Import complete!"
