#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
{ for m in migrations/*.sql; do cat "$m"; echo; done; } | cat -s > instalar-tudo.sql
