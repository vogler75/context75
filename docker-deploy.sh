#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Detect docker compose command (v2 plugin or standalone v1)
if docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_CMD=(docker-compose)
else
  echo "Error: Docker Compose is not installed. Please install Docker with the Compose plugin." >&2
  exit 1
fi

# Generate .env from .env.docker.example on first run
if [ ! -f .env ]; then
  if [ ! -f .env.docker.example ]; then
    echo "Error: .env.docker.example not found." >&2
    exit 1
  fi
  cp .env.docker.example .env

  # Generate a strong random DB password
  if command -v openssl >/dev/null 2>&1; then
    RAND_PW="$(openssl rand -hex 24)"
  else
    RAND_PW="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32)"
  fi
  sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=${RAND_PW}/" .env
  chmod 600 .env
  echo "[deploy] Created .env with a generated DB_PASSWORD."
  echo "[deploy] Review .env if you want to customize APP_PORT, APP_BIND_IP, or ADMIN_PASSWORD."
fi

# Load APP_BIND_IP and APP_PORT for healthcheck output
set -a
# shellcheck disable=SC1091
source .env
set +a

APP_PORT="${APP_PORT:-8010}"
APP_BIND_IP="${APP_BIND_IP:-127.0.0.1}"

mkdir -p "$SCRIPT_DIR/data/postgres" "$SCRIPT_DIR/data/uploads" "$SCRIPT_DIR/data/model-cache"

echo "[deploy] Building and starting PostgreSQL (pgvector) + Context75 app..."
"${COMPOSE_CMD[@]}" up -d --build

echo "[deploy] Waiting for app health endpoint on http://127.0.0.1:${APP_PORT}/api/health ..."
HEALTH_HOST="$APP_BIND_IP"
if [ "$HEALTH_HOST" = "0.0.0.0" ]; then
  HEALTH_HOST="127.0.0.1"
fi

for i in $(seq 1 45); do
  if curl -fsS "http://${HEALTH_HOST}:${APP_PORT}/api/health" >/dev/null 2>&1; then
    echo ""
    echo "============================================================"
    echo "  Context75 / DocuMCP is UP and HEALTHY!"
    echo "  Public Portal : http://${HEALTH_HOST}:${APP_PORT}/"
    echo "  User Account  : http://${HEALTH_HOST}:${APP_PORT}/account"
    echo "  Admin Panel   : http://${HEALTH_HOST}:${APP_PORT}/admin"
    echo "  MCP Endpoint  : http://${HEALTH_HOST}:${APP_PORT}/api/mcp"
    echo "============================================================"
    exit 0
  fi
  printf "."
  sleep 2
done

echo ""
echo "[deploy] Timed out waiting for /api/health. Recent app logs:" >&2
"${COMPOSE_CMD[@]}" logs --tail=50 app
exit 1
