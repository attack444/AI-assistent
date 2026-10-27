#!/usr/bin/env bash
# Передеплой стека neobrain с гарантированной загрузкой env из project/.env.
# Причина: прошлый `docker stack deploy` запускали без экспорта переменных —
# ${POSTGRES_USER}/${POSTGRES_PASSWORD}/${REDIS_PASSWORD} подставились пустыми,
# из-за чего web/worker не могли подключиться к БД и Redis (5mb2.ru → 500).
set -euo pipefail

APP_DIR="/opt/ai-helper"
ENV_FILE="$APP_DIR/project/.env"
DEPLOY_DIR="$APP_DIR/project/deploy"

cd "$DEPLOY_DIR"

while IFS='=' read -r key value; do
  [[ -z "$key" || "$key" =~ ^[[:space:]]*# ]] && continue
  key=$(echo "$key" | xargs)
  value="${value%\"}"; value="${value#\"}"
  value="${value%\'}"; value="${value#\'}"
  export "$key=$value"
done < "$ENV_FILE"

# fail-closed: пустые креды не должны попасть в сервис
: "${POSTGRES_USER:?POSTGRES_USER пуст}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD пуст}"
: "${REDIS_PASSWORD:?REDIS_PASSWORD пуст}"

echo "[redeploy] переменные загружены, деплой стека neobrain"
docker stack deploy -c docker-stack.yml neobrain --with-registry-auth
# stack deploy не пересоздаёт задачи, если тег образа не изменился, — форсим,
# иначе новый код в том же теге просто не доедет до контейнеров.
docker service update --force --image deploy-neobrain-web:latest neobrain_web >/dev/null
docker service update --force --image deploy-neobrain-worker:latest neobrain_worker >/dev/null
echo "[redeploy] ok"
