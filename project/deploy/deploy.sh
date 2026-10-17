#!/usr/bin/env bash
# deploy.sh — деплой neobrain в 1 команду (с защитой и проверкой готовности)
set -e

cd /opt/ai-helper
echo "==> [1/4] git pull origin main"
git pull origin main

cd /opt/ai-helper/project/deploy
echo "==> [2/4] Удаляем зависшие контейнеры (защита от Conflict)"
docker rm -f neobrain-web 2>/dev/null || true

echo "==> [3/4] docker compose up -d --build neobrain-web"
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web

echo "==> [4/4] Ожидание готовности (health + SSR)"
# После рестарта приложение поднимает слушатель быстро, но первые SSR-запросы
# могут отдавать ошибку, пока прогреваются Prisma и кэши. Поэтому ждём не
# фиксированные 5 секунд, а реальный ответ страницы (до 90 с).
READY=0
H="000"
P="000"
for i in $(seq 1 45); do
  H=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:8080/health || echo "000")
  P=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://127.0.0.1:8080/neobrain || echo "000")
  if [ "$H" = "200" ] && [ "$P" = "200" ]; then
    READY=1
    echo "✅ Готово за ~$((i * 2)) с: health=$H, страница=$P"
    break
  fi
  sleep 2
done

if [ "$READY" = "1" ]; then
  docker ps --format "table {{.Names}}\t{{.Status}}"
  exit 0
fi

echo "❌ Деплой провален: страница не отвечает (health=$H, page=$P)"
docker logs --tail 40 neobrain-web
exit 1

