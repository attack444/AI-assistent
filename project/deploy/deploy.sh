#!/usr/bin/env bash
# deploy.sh — деплой neobrain в 1 команду (с защитой)
set -e

cd /opt/ai-helper
echo "==> [1/4] git pull origin main"
git pull origin main

cd /opt/ai-helper/project/deploy
echo "==> [2/4] Удаляем зависшие контейнеры (защита от Conflict)"
docker rm -f neobrain-web 2>/dev/null || true

echo "==> [3/4] docker compose up -d --build neobrain-web"
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web

echo "==> [4/4] Проверка живости (Healthcheck)"
sleep 5
HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8080/health || echo "000")

if [ "$HTTP_CODE" = "200" ]; then
  echo "✅ Деплой успешен. Health = 200"
  docker ps --format "table {{.Names}}\t{{.Status}}"
  exit 0
else
  echo "❌ ОШИБКА: Health вернул $HTTP_CODE. Деплой провален."
  docker logs --tail 30 neobrain-web
  exit 1
fi
