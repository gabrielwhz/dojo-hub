#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
docker compose exec -T postgres pg_dump -U evolution evolution | gzip > "backups/evolution-$(date +%F).sql.gz"
find backups -name '*.sql.gz' -mtime +14 -delete
echo "Backup salvo em backups/"
