#!/usr/bin/env bash
# =============================================================================
# Instala o servidor de WhatsApp (Evolution API) num VPS Ubuntu novo.
# Uso (no VPS, como root):   bash instalar.sh
# Antes: crie o subdomínio (ex.: whats.seudominio.com.br) apontando para o IP do VPS.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")"

echo "== 1/4 Instalando o Docker (se ainda não tiver)"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

echo "== 2/4 Configuração"
if [ ! -f .env ]; then
  read -rp "Subdomínio do servidor (ex.: whats.seudominio.com.br): " DOMINIO
  read -rp "Nome que aparece em 'Aparelhos conectados' no celular [Sistema da Academia]: " NOME
  NOME=${NOME:-Sistema da Academia}
  CHAVE=$(openssl rand -hex 24)
  SENHA=$(openssl rand -hex 16)
  cat > .env <<CFG
DOMINIO=$DOMINIO
EVOLUTION_API_KEY=$CHAVE
SENHA_BANCO=$SENHA
NOME_NO_CELULAR=$NOME
CFG
  chmod 600 .env
fi
source .env

echo "== 3/4 Liberando o firewall (portas 22, 80 e 443)"
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null || true
fi

echo "== 4/4 Subindo o servidor"
docker compose up -d
echo "Aguardando o HTTPS ficar pronto (até 1 minuto)…"
for i in $(seq 1 30); do
  if curl -fsS "https://$DOMINIO" >/dev/null 2>&1; then break; fi
  sleep 2
done

cat <<FIM

=====================================================================
 PRONTO! Guarde estes dois valores (vão nos Secrets do Supabase):

   EVOLUTION_URL     = https://$DOMINIO
   EVOLUTION_API_KEY = $EVOLUTION_API_KEY

 Teste no navegador: https://$DOMINIO  (deve mostrar uma mensagem de boas-vindas)
 Para ver os registros:      docker compose logs -f evolution
 Para atualizar/reiniciar:   docker compose pull && docker compose up -d
=====================================================================
FIM
