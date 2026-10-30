#!/usr/bin/env bash
# =============================================================================
#  deploy-stack.sh — деплой NeoBrain через Docker Swarm.
#
#  Преимущества над compose:
#    - rolling update (start-first): нет 502 при деплое
#    - авто-откат при провале healthcheck
#    - docker service rollback <name> — откат одной командой
#
#  Что делает:
#    1. Загружает .env безопасно (построчно, без source)
#    2. Собирает образы (web, gateway, worker)
#    3. docker stack deploy — Swarm сам делает rolling update
#    4. Ждёт, пока все сервисы станут healthy
#    5. Если что-то упало — показывает статус + логи, откат вручную
# =============================================================================
set -euo pipefail

APP_DIR="/opt/ai-helper"
DEPLOY_DIR="$APP_DIR/project/deploy"
STACK_NAME="neobrain"
ENV_FILE="$APP_DIR/project/.env"

log() { echo "[$(date '+%H:%M:%S')] $*"; }

# --- 1. Безопасная загрузка .env (без source!) ---
# Причина: .env содержит значения с пробелами и скобками без кавычек
# (OWNER_NAME=Вячеслав Сундуков, LEGAL_STATUS=Самозанятый, налог... (НПД)).
# `source` пытается выполнить их как команды → ошибка. `read` построчно — надёжно.
load_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    log "❌ $ENV_FILE не найден"
    exit 1
  fi
  while IFS='=' read -r key value; do
    # пропускаем пустые строки и комментарии
    [[ -z "$key" || "$key" =~ ^[[:space:]]*# ]] && continue
    # убираем пробелы вокруг key
    key=$(echo "$key" | xargs)
    # убираем кавычки вокруг value, если есть
    value="${value%\"}"; value="${value#\"}"
    value="${value%\'}"; value="${value#\'}"
    export "$key=$value"
  done < "$ENV_FILE"
  log "✅ .env загружен ($(grep -c '^[A-Z]' "$ENV_FILE") переменных)"
}

# --- 2. Сборка образов ---
build_images() {
  log "[1/4] Сборка образов"
  cd "$APP_DIR/neobrain"

  log "  → web"
  docker build -t deploy-neobrain-web:latest \
    -f services/web/Dockerfile . > /dev/null

  log "  → gateway"
  docker build -t deploy-neobrain-gateway:latest \
    -f services/llm-gateway/Dockerfile services/llm-gateway > /dev/null

  log "  → worker"
  docker build -t deploy-neobrain-worker:latest \
    -f services/worker/Dockerfile . > /dev/null

  log "✅ Образы собраны"
}

# --- 3. Деплой ---
deploy_stack() {
  log "[2/4] docker stack deploy"
  cd "$DEPLOY_DIR"
  docker stack deploy -c docker-stack.yml "$STACK_NAME" --with-registry-auth
  # stack deploy не видит изменения содержимого образа при том же теге —
  # без force-update новый код может не доехать до контейнеров.
  for svc in web gateway worker; do
    docker service update --force --image "deploy-neobrain-$svc:latest" "${STACK_NAME}_$svc" >/dev/null
  done
  log "✅ Stack отправлен в Swarm (force-update образов)"
}

# --- 4. Ожидание готовности ---
wait_ready() {
  log "[3/4] Ожидание готовности сервисов (до 120 сек)"
  local TIMEOUT=120
  local START=$(date +%s)
  while true; do
    local ALL_READY=1
    for svc in web gateway worker; do
      local REPLICAS=$(docker service ls --filter "name=${STACK_NAME}_${svc}" --format '{{.Replicas}}' | head -1)
      local RUNNING=$(echo "$REPLICAS" | cut -d'/' -f1)
      local DESIRED=$(echo "$REPLICAS" | cut -d'/' -f2)
      if [[ "$RUNNING" != "$DESIRED" || "$DESIRED" == "0" ]]; then
        ALL_READY=0
      fi
    done
    if [[ "$ALL_READY" == "1" ]]; then
      log "  ✅ Все сервисы готовы"
      break
    fi
    local NOW=$(date +%s)
    if [[ $((NOW - START)) -gt $TIMEOUT ]]; then
      log "⚠️ Таймаут. Статус сервисов:"
      docker stack services "$STACK_NAME"
      log "  Логи web (последние 20):"
      docker service logs "${STACK_NAME}_web" --tail 20 2>&1 | tail -20
      exit 1
    fi
    sleep 3
  done
}

# --- 5. Проверка через health ---
smoke_test() {
  log "[4/4] Smoke-тест (health + главная)"
  local H=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://127.0.0.1:8080/health || echo "000")
  local P=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 http://127.0.0.1:8080/neobrain || echo "000")
  local R=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 http://127.0.0.1:8080/ || echo "000")
  # /neobrain — осознанный 301 на / (pages.js: pages.get("/neobrain") → redirect).
  # Раньше скрипт требовал здесь 200 и падал на КАЖДОМ успешном деплое.
  if [[ "$H" == "200" && "$R" == "200" && ( "$P" == "200" || "$P" == "301" ) ]]; then
    log "  ✅ health=$H, /=$R, /neobrain=$P"
  else
    log "  ⚠️ health=$H, /=$R, /neobrain=$P — проверь логи"
    docker service logs "${STACK_NAME}_web" --tail 30 2>&1 | tail -30
    exit 1
  fi
}

# --- Main ---
main() {
  log "════════════════════════════════════════"
  log "  NeoBrain Swarm deploy"
  log "════════════════════════════════════════"
  load_env
  build_images
  deploy_stack
  wait_ready
  smoke_test
  log "════════════════════════════════════════"
  log "  ✅ Деплой завершён"
  log "════════════════════════════════════════"
  docker stack services "$STACK_NAME"
}

main "$@"
