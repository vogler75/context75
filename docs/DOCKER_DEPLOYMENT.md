# Docker Compose Deployment Guide

This guide explains how to deploy **Context75 / DocuMCP** (Node.js app + PostgreSQL with `pgvector`) on a remote Linux server using Docker Compose.

## 1. Prerequisites on the Target Server

- Docker Engine + Docker Compose plugin (`docker compose version`)
- `curl` (used by `docker-deploy.sh` to verify `/api/health`)
- Reverse proxy with HTTPS (Caddy or Nginx recommended)

## 2. Quick Start

Clone or copy this repository to the target server and run:

```bash
./docker-deploy.sh
```

What `./docker-deploy.sh` does:
1. If `.env` does not exist yet, copies `.env.docker.example` to `.env` and generates a random `DB_PASSWORD`.
2. Builds the multi-stage Docker image (`Dockerfile`) and starts:
   - `context75-db` (`pgvector/pgvector:pg18`) storing database files in `./data/postgres`
   - `context75-app` (Node 20 Debian slim + local ONNX embedder) storing uploads in `./data/uploads` and the ONNX model cache in `./data/model-cache`
3. Waits for `GET /api/health` to become healthy.

> **First startup note:** On the very first boot, the app downloads the `Xenova/all-MiniLM-L6-v2` ONNX model (~23 MB) into `./data/model-cache`. Subsequent restarts are instant.

## 3. Migrating Your Existing Data (Database + Uploaded Files)

Use `export-data.sh` and `import-data.sh` to move both the PostgreSQL database (collections, documents, embeddings, users, MCP logs) and all uploaded files in a single `.tar.gz` bundle. Both scripts auto-detect whether they are running against a local PostgreSQL setup or a Docker Compose stack.

1. On the **old** server, create a full export archive:
   ```bash
   ./export-data.sh
   # Creates ./backups/context75-export-YYYYMMDD-HHMMSS.tar.gz
   ```
2. Copy that `.tar.gz` file to the **new** server.
3. On the **new** server (after running `./docker-deploy.sh` once):
   ```bash
   ./import-data.sh context75-export-YYYYMMDD-HHMMSS.tar.gz
   ```

*(You can also pass `--mode local` or `--mode docker` explicitly, and `--yes` to skip the confirmation prompt.)*

## 4. Reverse Proxy Configuration (HTTPS)

By default, `docker-compose.yml` binds the app to `127.0.0.1:8010`. Put Caddy or Nginx in front of it for TLS/HTTPS (replace `docs.rocworks.at` with your chosen subdomain):

### Option A: Caddy (Automatic HTTPS)

```caddyfile
docs.rocworks.at {
    reverse_proxy 127.0.0.1:8010 {
        flush_interval -1
    }
}
```

### Option B: Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name docs.rocworks.at;

    # ssl_certificate / ssl_certificate_key ...

    # Allow large PDF / ZIP documentation uploads
    client_max_body_size 100M;

    location / {
        proxy_pass http://127.0.0.1:8010;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Required for MCP Streamable HTTP / SSE responses
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
    }
}
```

## 5. Day-2 Operations

- **View logs:** `docker compose logs -f app`
- **Update after `git pull`:** `./docker-deploy.sh`
- **Backup database:** `./docker-backup.sh` (writes gzipped SQL to `./backups/`)
- **Stop stack:** `docker compose down` (preserves all volumes)
