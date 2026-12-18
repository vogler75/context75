#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

MODE="auto"
OUT_FILE=""
PG_DOCKER_IMAGE="${PG_DOCKER_IMAGE:-${PG_IMAGE:-pgvector/pgvector:pg18}}"

usage() {
  cat <<EOF
Usage: $0 [--mode auto|docker|local] [--output <path.tar.gz>] [--pg-image <image>]

Exports the Context75 PostgreSQL database and uploaded file storage into a single
portable .tar.gz archive.

Options:
  --mode <auto|docker|local>  Source environment (default: auto-detect running Docker stack)
  --output <file.tar.gz>      Destination archive path (default: ./backups/context75-export-<timestamp>.tar.gz)
  --pg-image <image>          Docker image for pg_dump in local mode (default: pgvector/pgvector:pg18)
  -h, --help                  Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --mode)
      MODE="${2:-}"
      shift 2
      ;;
    --output|-o)
      OUT_FILE="${2:-}"
      shift 2
      ;;
    --pg-image)
      PG_DOCKER_IMAGE="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ ! -f .env ]; then
  echo "Error: .env not found in $SCRIPT_DIR" >&2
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

BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR/backups}"
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
if [ -z "$OUT_FILE" ]; then
  OUT_FILE="${BACKUP_DIR}/context75-export-${TIMESTAMP}.tar.gz"
fi
mkdir -p "$(dirname "$OUT_FILE")"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
mkdir -p "$WORK_DIR/uploads"

DB_USER="${DB_USER:-context75}"
DB_NAME="${DB_NAME:-context75}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"

echo "[export] Mode: ${MODE}"
echo "[export] Exporting PostgreSQL database '${DB_NAME}'..."

if [ "$MODE" = "docker" ]; then
  docker compose exec -T db pg_dump \
    -U "$DB_USER" \
    -d "$DB_NAME" \
    --schema=public \
    --no-owner \
    --no-acl \
    --clean \
    --if-exists \
    > "$WORK_DIR/database.sql"

  echo "[export] Exporting uploaded files from Docker volume (/app/uploads)..."
  docker compose exec -T app tar -C /app/uploads -cf - . | tar -C "$WORK_DIR/uploads" -xf -
else
  if command -v docker >/dev/null 2>&1; then
    echo "[export] Using Docker image '${PG_DOCKER_IMAGE}' to run pg_dump against ${DB_HOST}:${DB_PORT}..."
    docker run --rm --network host \
      -e PGPASSWORD="${DB_PASSWORD:-}" \
      "$PG_DOCKER_IMAGE" \
      pg_dump \
        -h "$DB_HOST" \
        -p "$DB_PORT" \
        -U "$DB_USER" \
        -d "$DB_NAME" \
        --schema=public \
        --no-owner \
        --no-acl \
        --clean \
        --if-exists \
        > "$WORK_DIR/database.sql"
  elif command -v pg_dump >/dev/null 2>&1; then
    PGPASSWORD="${DB_PASSWORD:-}" pg_dump \
      -h "$DB_HOST" \
      -p "$DB_PORT" \
      -U "$DB_USER" \
      -d "$DB_NAME" \
      --schema=public \
      --no-owner \
      --no-acl \
      --clean \
      --if-exists \
      > "$WORK_DIR/database.sql"
  else
    echo "Error: Neither docker nor pg_dump is installed on this host." >&2
    exit 1
  fi

  echo "[export] Exporting local uploaded files..."
  if [ -d "$SCRIPT_DIR/uploads" ] && [ "$(ls -A "$SCRIPT_DIR/uploads" 2>/dev/null)" ]; then
    cp -a "$SCRIPT_DIR/uploads/." "$WORK_DIR/uploads/"
  fi
  if [ -d "$SCRIPT_DIR/server/uploads" ] && [ "$(ls -A "$SCRIPT_DIR/server/uploads" 2>/dev/null)" ]; then
    cp -a "$SCRIPT_DIR/server/uploads/." "$WORK_DIR/uploads/"
  fi
fi

FILE_COUNT="$(find "$WORK_DIR/uploads" -type f | wc -l | tr -d ' ')"
cat > "$WORK_DIR/manifest.json" <<EOF
{
  "exportedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "sourceMode": "${MODE}",
  "database": "${DB_NAME}",
  "uploadedFilesCount": ${FILE_COUNT}
}
EOF

echo "[export] Packing archive (${FILE_COUNT} uploaded file(s))..."
tar -C "$WORK_DIR" -czf "$OUT_FILE" manifest.json database.sql uploads

echo "[export] Export complete: ${OUT_FILE} ($(du -h "$OUT_FILE" | cut -f1))"
