#!/usr/bin/env bash
set -euo pipefail
export PGOPTIONS="-c client_min_messages=warning"
cd "$(dirname "$0")/.."
falhas=0
for teste in testes/teste_*.sql; do
  banco="teste_$(basename "$teste" .sql)"
  psql -q -d postgres -c "drop database if exists $banco" -c "create database $banco" >/dev/null
  psql -q -d "$banco" -f testes/stubs.sql >/dev/null 2>&1 || true
  for m in migrations/*.sql; do psql -q -d "$banco" -v ON_ERROR_STOP=1 -f "$m" >/dev/null; done
  psql -q -d "$banco" -c "grant select, insert, update, delete on all tables in schema storage to authenticated" >/dev/null
  if psql -q -d "$banco" -f "$teste" 2>/dev/null | grep -q "FIM |"; then
    echo "ok     $teste"
  else
    echo "falhou $teste"; falhas=$((falhas + 1))
  fi
done
exit $falhas
