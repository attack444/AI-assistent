#!/usr/bin/env bash
# =============================================================================
#  deploy.sh — деплой NeoBrain через Docker Swarm (zero-downtime).
#
#  Заменяет старый compose-деплой. Преимущества:
#    - rolling update (start-first): нет 502 при деплое
#    - авто-откат при провале healthcheck
#    - docker service rollback <name> — откат одной командой
#
#  Использование:
#    ./deploy.sh           # деплой текущего коммита
#    ./deploy.sh --rollback  # откат последнего деплоя
# =============================================================================
set -euo pipefail

APP_DIR="/opt/ai-helper"
DEPLOY_DIR="$APP_DIR/project/deploy"
STACK_NAME="neobrain"
ENV_FILE="$APP_DIR/project/.env"

log() { echo "[$(date '+%H:%M:%S')] $*"; }

# --- Откат одной командой ---
if [[ "${1:-}" == "--rollback" ]]; then
  log "Откат стека $STACK_NAME"
  docker service rollback "${STACK_NAME}_web"
  docker service rollback "${STACK_NAME}_gateway"
  log "✅ Откат запущен. Проверь: docker stack services $STACK_NAME"
  exit 0
fi

# --- Безопасная загрузка .env (без source) ---
load_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    log "❌ $ENV_FILE не найден"
    exit 1
  fi
  eval "$(python3 - <<'PY'
import pathlib, shlex
env_path = pathlib.Path("/opt/ai-helper/project/.env")
lines = []
for line in env_path.read_text(encoding="utf-8").splitlines():
    s = line.strip()
    if not s or s.startswith("#") or "=" not in s:
        continue
    key, _, value = s.partition("=")
    key = key.strip()
    if value.startswith('"') and value.endswith('"'):
        value = value[1:-1]
    elif value.startswith("'") and value.endswith("'"):
        value = value[1:-1]
    lines.append(f"export {key}={shlex.quote(value)}")
print("\n".join(lines))
PY
)"
  export SESSION_SECRET="${NEOBRAIN_SESSION_SECRET:-${SECRET_KEY}}"
  if [[ -z "${SESSION_SECRET:-}" ]]; then
    log "❌ SESSION_SECRET пустой — проверь .env (SECRET_KEY)"
    exit 1
  fi
  log "✅ .env загружен"
}

# --- Git pull ---
git_pull() {
  log "[1/4] git pull origin main"
  cd "$APP_DIR"
  git pull origin main
}

# --- Сборка образов ---
build_images() {
  log "[2/4] Сборка образов"
  cd "$APP_DIR/neobrain"
  docker build -t deploy-neobrain-web:latest -f services/web/Dockerfile . > /dev/null
  docker build -t deploy-neobrain-gateway:latest -f services/llm-gateway/Dockerfile services/llm-gateway > /dev/null
  docker build -t deploy-neobrain-worker:latest -f services/worker/Dockerfile . > /dev/null
  log "✅ Образы собраны"
}

# --- Деплой ---
deploy_stack() {
  log "[3/4] docker stack deploy"
  cd "$DEPLOY_DIR"
  docker stack deploy -c docker-stack.yml "$STACK_NAME" --with-registry-auth
  log "✅ Stack отправлен в Swarm"

  # Swarm с локальными образами не видит обновление, если тег тот же (:latest).
  # Принудительно пересоздаём web и gateway (rolling update, zero-downtime).
  # Worker — тоже, но с задержкой 5 сек (stop-first, чтобы не было двойной обработки).
  log "  → Принудительное обновление web (rolling update)"
  docker service update --force --image deploy-neobrain-web:latest --detach neobrain_web > /dev/null
  log "  → Принудительное обновление gateway (rolling update)"
  docker service update --force --image deploy-neobrain-gateway:latest --detach neobrain_gateway > /dev/null
  log "  → Принудительное обновление worker (stop-first)"
  docker service update --force --image deploy-neobrain-worker:latest --detach neobrain_worker > /dev/null
  log "✅ Все сервисы обновлены (--force)"
}

# --- Ожидание + smoke-тест ---
wait_ready() {
  log "[4/4] Ожидание готовности (до 120 сек)"
  local TIMEOUT=120
  local START=$(date +%s)
  while true; do
    local ALL_READY=1
    for svc in web gateway worker; do
      local R=$(docker service ls --filter "name=${STACK_NAME}_${svc}" --format '{{.Replicas}}' | head -1)
      if [[ "$R" != "1/1" ]]; then ALL_READY=0; fi
    done
    if [[ "$ALL_READY" == "1" ]]; then
      log "  ✅ Все сервисы 1/1"
      break
    fi
    if [[ $(( $(date +%s) - START )) -gt $TIMEOUT ]]; then
      log "⚠️ Таймаут"
      docker stack services "$STACK_NAME"
      docker service logs "${STACK_NAME}_web" --tail 20 2>&1 | tail -20
      exit 1
    fi
    sleep 3
  done

  # Smoke-тест через nginx.
  #
  # ВАЖНО (исправлено 2026-10-30): проверка требовала 200 от /neobrain/ai-agent,
  # но с 2026-10-27 этот путь отдаёт 301 → "/" (pages.js: pages.get("/ai-agent")
  # res.redirect(301, "/")). То есть ЛЮБОЙ успешный деплой заканчивался
  # «⚠️ … exit 1» и CD красил релиз в красный. Теперь:
  #   * /health      — 200 (процесс жив);
  #   * /            — 200 (SSR реально рендерит главную — этого достаточно);
  #   * /neobrain    — 301 на / (осознанный канон, см. pages.js);
  #   * /ai-agent    — 301 на / (то же).
  local H=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://127.0.0.1:8080/health || echo "000")
  local R=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 http://127.0.0.1:8080/ || echo "000")
  local P=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 http://127.0.0.1:8080/neobrain || echo "000")
  local A=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 http://127.0.0.1:8080/neobrain/ai-agent || echo "000")
  if [[ "$H" == "200" && "$R" == "200" && ( "$P" == "200" || "$P" == "301" ) && ( "$A" == "200" || "$A" == "301" ) ]]; then
    log "  ✅ health=$H, /=$R, /neobrain=$P, /ai-agent=$A"
  else
    log "  ⚠️ health=$H, /=$R, /neobrain=$P, /ai-agent=$A"
    docker service logs "${STACK_NAME}_web" --tail 30 2>&1 | tail -30
    exit 1
  fi
}

# --- Подготовка инфраструктуры (сеть + nginx snippets) ------------
prepare_infra() {
  log "[2.5/4] infra: overlay + nginx snippets"
  docker network create --driver overlay --attachable neobrain_sandbox_overlay 2>/dev/null || true
  if [ -d "$DEPLOY_DIR/nginx-snippets" ]; then
    cp -f "$DEPLOY_DIR"/nginx-snippets/*.conf /etc/nginx/snippets/ 2>/dev/null || true
    if command -v nginx >/dev/null 2>&1; then
      nginx -t 2>&1 | tail -1
      systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true
    fi
  fi
}

main() {
  log "════════════════════════════════════════"
  log "  NeoBrain Swarm deploy"
  log "════════════════════════════════════════"
  load_env
  git_pull
  build_images
  prepare_infra
  deploy_stack
  wait_ready
  log "════════════════════════════════════════"
  log "  ✅ Деплой завершён"
  log "════════════════════════════════════════"
  docker stack services "$STACK_NAME"
}

main "$@"
