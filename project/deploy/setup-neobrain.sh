#!/usr/bin/env bash
# NeoBrain + игровая студия 5mb2 на том же VPS, что и панель.
# Запускать ПОСЛЕ project/deploy/setup.sh и update.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEPLOY="$(cd "$(dirname "$0")" && pwd)"
cd "$DEPLOY"

echo "==> NeoBrain: подготовка БД neobrain в общем PostgreSQL"
NET_NAME="${AI_NET_NAME:-deploy_ai-net}"
PG_USER="${POSTGRES_USER:-aihelper}"
PG_PASS="${POSTGRES_PASSWORD:-changeme123}"
PG_DB="${POSTGRES_DB:-aihelper}"

docker compose -f docker-compose.prod.yml exec -T db psql -U "$PG_USER" -d postgres -tc \
  "SELECT 1 FROM pg_database WHERE datname='neobrain'" | grep -q 1 || \
  docker compose -f docker-compose.prod.yml exec -T db psql -U "$PG_USER" -d postgres -c \
  "CREATE DATABASE neobrain OWNER $PG_USER;"

echo "==> NeoBrain: модель Ollama qwen2.5:3b (если ещё нет)"
docker compose -f docker-compose.prod.yml exec -T ollama ollama pull qwen2.5:3b 2>/dev/null || \
  echo "    (ollama pull вручную: docker exec ai-helper-ollama ollama pull qwen2.5:3b)"

echo "==> NeoBrain: сборка и запуск (web :8080, gateway, worker)"
export AI_NET_NAME="$NET_NAME"
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml build neobrain-gateway neobrain-web neobrain-worker
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d neobrain-gateway neobrain-web neobrain-worker

echo "==> Проверка"
sleep 3
curl -sf "http://127.0.0.1:8080/health" && echo " — neobrain-web OK" || echo "WARN: neobrain-web не отвечает на :8080"

echo "==> NeoBrain: миграции (авто при старте) + seed курсов Learn"
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml exec -T neobrain-web \
  node /app/scripts/seed.js 2>/dev/null || \
  echo "    (seed вручную: docker exec neobrain-web node /app/scripts/seed.js)"

echo ""
echo "Добавь в project/.env (панель → NeoBrain Learn API):"
echo "  NEOBRAIN_INTERNAL_URL=http://neobrain-web:8080"
echo "  Затем: docker compose -f docker-compose.prod.yml up -d app"
echo "Дальше (вручную):"
echo "  1. sudo cp nginx-platform.conf.template /etc/nginx/sites-available/ai-platform"
echo "  2. Подставь реальные домены (по умолчанию: neobrain.site → SaaS/деплой/SEO"
echo "     на \"/\" + Studio IDE на /console/*, 5mb2.ru → игровая студия целиком),"
echo "     затем: sudo nginx -t && sudo systemctl reload nginx"
echo "  3. Панель/Studio IDE (write_file/apply_edits) — /console/* и на IP сервера,"
echo "     и на neobrain.site (basePath=/console, см. project/web/Dockerfile)"
echo ""
echo "Подробно: project/deploy/DEPLOY_LATER_RU.md"
