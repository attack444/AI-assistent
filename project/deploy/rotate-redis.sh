#!/usr/bin/env bash
# Ротация REDIS_PASSWORD: env-файлы → redis-контейнер → stack (web/worker/gateway).
# При ошибке — откат на старый пароль.
set -euo pipefail

APP=/opt/ai-helper
ENVF="$APP/project/.env"
DEPLOY_ENVF="$APP/project/deploy/.env"
STAMP=$(date +%Y%m%d-%H%M)

load_env() {
  while IFS='=' read -r k v; do
    [[ -z "$k" || "$k" =~ ^[[:space:]]*# ]] && continue
    k=$(echo "$k" | xargs)
    v="${v%\"}"; v="${v#\"}"
    export "$k=$v"
  done < "$ENVF"
}

load_env
OLD="$REDIS_PASSWORD"
if ! docker exec ai-helper-redis redis-cli -a "$OLD" --no-auth-warning ping 2>/dev/null | grep -q PONG; then
  echo "❌ текущий пароль не подходит к redis — ротация отменена"
  exit 1
fi

NEW=$(openssl rand -hex 32)
cp "$ENVF" "$ENVF.bak-$STAMP"
cp "$DEPLOY_ENVF" "$DEPLOY_ENVF.bak-$STAMP"

rollback() {
  trap - ERR
  echo "↩️ откат на старый пароль"
  cp "$ENVF.bak-$STAMP" "$ENVF"
  cp "$DEPLOY_ENVF.bak-$STAMP" "$DEPLOY_ENVF"
  export REDIS_PASSWORD="$OLD"
  ( cd "$APP/project/deploy" && docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate redis ) || true
  sleep 3
  bash "$APP/project/deploy/redeploy-neobrain.sh" || true
}
trap 'rollback' ERR

sed -i "s/^REDIS_PASSWORD=.*/REDIS_PASSWORD=$NEW/" "$ENVF" "$DEPLOY_ENVF"
sed -i "s#^REDIS_URL=.*#REDIS_URL=redis://:$NEW@redis:6379/1#" "$ENVF" "$DEPLOY_ENVF"
export REDIS_PASSWORD="$NEW"
export REDIS_URL="redis://:$NEW@redis:6379/1"

cd "$APP/project/deploy"
docker compose -f docker-compose.prod.yml config -q
docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate redis
# compose-файл подключает redis только к ai-net; swarm-сервисам нужен алиас
# `redis` в overlay-сети. Без этого web/worker получают ENOTFOUND redis.
docker network connect --alias redis neobrain_swarm_enc ai-helper-redis 2>/dev/null || true
sleep 3
docker exec ai-helper-redis redis-cli -a "$NEW" --no-auth-warning ping | grep -q PONG
echo "✅ redis перезапущен с новым паролем"

bash "$APP/project/deploy/redeploy-neobrain.sh"
sleep 20

WEB=$(docker ps -q -f name=neobrain_web)
docker exec "$WEB" node -e 'const u=new URL(process.env.REDIS_URL);if(!u.password)process.exit(1);console.log("web redis pass len:",u.password.length)'
curl -sf -o /dev/null https://neobrain.site/neobrain/login
docker exec ai-helper-redis redis-cli -a "$NEW" --no-auth-warning ping | grep -q PONG
echo "✅ ротация завершена"
trap - ERR
