#!/usr/bin/env bash
# Faz uma cópia das conexões de WhatsApp (assim ninguém precisa ler o QR de novo
# se o servidor tiver problema). Agende no cron do VPS: 0 4 * * * /root/servidor-whatsapp/backup.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
docker compose exec -T postgres pg_dump -U evolution evolution | gzip > "backups/evolution-$(date +%F).sql.gz"
find backups -name '*.sql.gz' -mtime +14 -delete
echo "Backup salvo em backups/"
