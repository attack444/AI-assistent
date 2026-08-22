#!/usr/bin/env bash
#
# deploy.sh — деплой neobrain в 1 команду
# Использование: bash /opt/ai-helper/project/deploy/deploy.sh
#
# Что делает:
#   1. git pull последних изменений из origin/main
#   2. Пересобирает и поднимает контейнер neobrain-web
#   3. Показывает статус контейнеров и последние логи
#
set -e

cd /opt/ai-helper
echo "==> git pull origin main"
git pull origin main

cd /opt/ai-helper/project/deploy
echo "==> docker compose up -d --build neobrain-web"
docker compose -f docker-compose.prod.yml -f docker-compose.neobrain.yml up -d --build neobrain-web

echo "==> docker ps"
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

echo "==> последние логи neobrain-web (30 строк)"
docker logs --tail 30 neobrain-web

echo "==> Деплой завершён OK"
