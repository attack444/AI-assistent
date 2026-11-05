#!/usr/bin/env bash
# =============================================================================
#  deploy.sh — деплой NeoBrain через Docker Swarm (zero-downtime).
#
#  Заменяет старый compose-деплой. Преимущества:
#    - rolling update (start-first): нет 502 при деплое
#    - авто-откат при провале healthcheck
#    - docker service rollback <name> — откат одной командой
#
#  Порядок шагов (важен):
#    1. git pull
#    2. сборка образов
#    2.5. infra (overlay-сеть + nginx snippets)
#    3. МИГРАЦИИ БД — до пересоздания контейнеров, с дампом. Если миграция
#       упала, работающий стек остаётся нетронутым.
#    4. docker stack deploy + force-update сервисов
#    5. ожидание 1/1 и smoke-тест
#
#  Использование:
#    ./deploy.sh             # деплой текущего коммита
#    ./deploy.sh --rollback  # откат последнего деплоя
# =============================================================================
set -euo pipefail

APP_DIR="/opt/ai-helper"
DEPLOY_DIR="$APP_DIR/project/deploy"
STACK_NAME="neobrain"
ENV_FILE="$APP_DIR/project/.env"
# Overlay-сеть стека (external, создаётся при первичной настройке).
STACK_NET="${STACK_NET:-neobrain_swarm_enc}"
# Куда кладём дамп перед миграцией.
BACKUP_DIR="${BACKUP_DIR:-/var/backups/neobrain}"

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
  log "[1/5] git pull origin main"
  cd "$APP_DIR"
  git fetch origin main
  # Сервер — deployment-checkout, а не рабочая копия. Разрешаем только
  # CRLF-шум (он появляется от checkout), но не реальные локальные правки.
  if ! git diff --ignore-cr-at-eol --quiet; then
    log "  ❌ на сервере есть локальные изменения — деплой остановлен"
    git status --short
    exit 1
  fi
  # Сгенерированная сборка игры может оставить untracked-файлы; чистим только
  # её каталог, чтобы не задеть остальные данные.
  git clean -fd -- neobrain/services/web/src/public/games/ocean-2048 2>/dev/null || true
  git reset --hard origin/main
}

# --- Сборка образов ---
build_images() {
  log "[2/5] Сборка образов"

  # ПРИЧИНА ПАДЕНИЙ CI (2026-10-30): кэш сборки разросся до 69 ГБ при 19 ГБ
  # свободных на диске, и `docker build` падал с нехваткой места. Раньше это
  # ловилось только глазами в логе GitHub Actions. Теперь чистим старый кэш
  # перед сборкой и падаем РАНО и понятно, если места всё равно нет.
  local free_gb
  free_gb=$(df -Pk / | awk 'NR==2 {printf "%d", $4/1024/1024}')
  log "  свободно на диске: ${free_gb} ГБ"
  if [ "${free_gb}" -lt 5 ]; then
    log "  слишком мало места — чищу кэш сборки"
    docker builder prune -f --filter until=24h > /dev/null 2>&1 || true
    free_gb=$(df -Pk / | awk 'NR==2 {printf "%d", $4/1024/1024}')
    log "  после чистки: ${free_gb} ГБ"
    if [ "${free_gb}" -lt 3 ]; then
      log "  ❌ меньше 3 ГБ свободного места — сборка невозможна, деплой остановлен"
      log "     освободите место: docker builder prune -f"
      exit 1
    fi
  fi
  # Раз в деплой подчищаем кэш старше 3 суток: он не нужен и только растёт.
  docker builder prune -f --filter until=72h > /dev/null 2>&1 || true

  cd "$APP_DIR/neobrain"
  docker build -t deploy-neobrain-web:latest -f services/web/Dockerfile . > /dev/null
  docker build -t deploy-neobrain-gateway:latest -f services/llm-gateway/Dockerfile services/llm-gateway > /dev/null
  docker build -t deploy-neobrain-worker:latest -f services/worker/Dockerfile . > /dev/null
  log "✅ Образы собраны"
}

# --- Миграции БД -------------------------------------------------------------
# В Swarm миграции НЕ применяются автоматически: у сервиса web нет `command`,
# `Dockerfile` заканчивается `CMD ["node","src/index.js"]`. Раньше шаг делали
# руками и забывали — после деплоя кода с новой схемой прод отдавал 500.
#
# Теперь: проверяем статус -> при необходимости дамп -> migrate deploy.
# Выполняется ДО stack deploy, поэтому упавшая миграция не трогает работающий
# стек (контейнеры продолжают жить на старом коде и старой схеме).
prisma_run() {
  docker run --rm \
    --network "$STACK_NET" \
    -e NODE_ENV=production \
    -e DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/neobrain?schema=public" \
    deploy-neobrain-web:latest \
    npx prisma "$@" --schema=prisma/schema.prisma
}

db_migrate() {
  log "[3/5] Миграции БД"
  local OUT
  OUT="$(prisma_run migrate status 2>&1 || true)"

  if echo "$OUT" | grep -qiE "up to date|No pending migrations"; then
    log "  ✅ неприменённых миграций нет"
    return 0
  fi

  log "  ⏳ есть неприменённые миграции — делаю дамп перед изменением схемы"
  mkdir -p "$BACKUP_DIR"
  local DUMP="$BACKUP_DIR/pre-migrate-$(date '+%Y%m%d-%H%M%S').sql.gz"
  if ! docker exec ai-helper-db pg_dump -U "$POSTGRES_USER" neobrain | gzip > "$DUMP"; then
    log "  ❌ дамп не удался — миграцию не запускаю, стек не тронут"
    exit 1
  fi
  log "  ✅ дамп: $DUMP ($(du -h "$DUMP" 2>/dev/null | cut -f1))"

  if ! prisma_run migrate deploy; then
    log "  ❌ migrate deploy упал — деплой остановлен, работающий стек не изменён"
    log "     что смотреть:"
    log "       docker exec ai-helper-db psql -U $POSTGRES_USER -d neobrain \\"
    log "         -c 'select migration_name, finished_at, logs from _prisma_migrations order by started_at desc limit 5;'"
    log "     восстановить из дампа: zcat $DUMP | docker exec -i ai-helper-db psql -U $POSTGRES_USER -d neobrain"
    exit 1
  fi
  log "  ✅ миграции применены"
}

# --- Деплой ---
deploy_stack() {
  log "[4/5] docker stack deploy"
  cd "$DEPLOY_DIR"
  # Запоминаем контейнер, который работает СЕЙЧАС: после обновления проверим,
  # что он реально заменён (иначе см. защиту от ложного успеха в wait_ready).
  OLD_WEB_CONTAINER=$(docker ps -q -f "name=${STACK_NAME}_web" | head -1)
  log "  текущий web-контейнер: ${OLD_WEB_CONTAINER:-нет}"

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
  log "  → Принудительное обновление agent_worker (stop-first)"
  if docker service inspect "${STACK_NAME}_agent_worker" >/dev/null 2>&1; then
    docker service update --force --image deploy-neobrain-web:latest --detach "${STACK_NAME}_agent_worker" > /dev/null
  fi
  log "✅ Все сервисы обновлены (--force)"
}

# Web слушает 8080 как Swarm-ingress, но снаружи должен быть доступен только
# nginx на localhost. Docker обходит UFW через DOCKER-USER, поэтому закрываем
# 8080 на внешнем интерфейсе явно. nginx продолжает ходить на 127.0.0.1:8080.
harden_web_port() {
  local iface
  iface=$(ip -4 route show default 2>/dev/null | awk '{print $5; exit}')
  if [[ -z "$iface" ]] || ! command -v iptables >/dev/null 2>&1; then
    log "  ⚠️ не удалось определить WAN-интерфейс/iptables — проверьте 8080 вручную"
    return 0
  fi
  if ! iptables -C DOCKER-USER -i "$iface" -p tcp --dport 8080 -m comment --comment block-public-web-8080 -j DROP 2>/dev/null; then
    iptables -I DOCKER-USER 1 -i "$iface" -p tcp --dport 8080 -m comment --comment block-public-web-8080 -j DROP
    log "  ✅ 8080 закрыт снаружи (nginx → 127.0.0.1:8080 работает)"
  else
    log "  ✅ 8080 уже закрыт снаружи"
  fi
}

install_firewall_unit() {
  if ! command -v systemctl >/dev/null 2>&1; then return 0; fi
  if [ ! -f "$DEPLOY_DIR/neobrain-firewall.service" ] || [ ! -f "$DEPLOY_DIR/block-public-8080.sh" ]; then
    log "  ⚠️ firewall unit/script не найдены — 8080 закроется только до перезагрузки"
    return 0
  fi
  install -m 0755 "$DEPLOY_DIR/block-public-8080.sh" /usr/local/sbin/neobrain-block-public-8080.sh
  install -m 0644 "$DEPLOY_DIR/neobrain-firewall.service" /etc/systemd/system/neobrain-firewall.service
  systemctl daemon-reload
  systemctl enable --now neobrain-firewall.service >/dev/null 2>&1 || true
  log "  ✅ firewall unit установлен (8080 закрыт после reboot)"
}

# --- Ожидание + smoke-тест ---
wait_ready() {
  log "[5/5] Ожидание готовности (до 120 сек)"
  local TIMEOUT=120
  local START=$(date +%s)
  while true; do
    local ALL_READY=1
    for svc in web gateway worker agent_worker; do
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

  # --- Защита от ЛОЖНОГО УСПЕХА -------------------------------------------
  # Реальный случай 2026-10-30: `docker stack deploy` не смог поднять задачи
  # (образ не резолвился / упал healthcheck), Swarm откатился на старые задачи,
  # а проверка «1/1» видела ЖИВЫЕ СТАРЫЕ контейнеры и объявляла успех. Smoke
  # тоже проходил — на старом коде. Релиз «зелёный», изменений в проде нет.
  #
  # Поэтому требуем, чтобы задачи реально пересоздались: ждём контейнер,
  # отличный от того, что работал до обновления.
  if [[ -n "${OLD_WEB_CONTAINER:-}" ]]; then
    local NEW_WEB="" waited=0
    while [[ $waited -lt 180 ]]; do
      NEW_WEB=$(docker ps -q -f "name=${STACK_NAME}_web" | head -1)
      if [[ -n "$NEW_WEB" && "$NEW_WEB" != "$OLD_WEB_CONTAINER" ]]; then
        log "  ✅ web пересоздан ($OLD_WEB_CONTAINER → $NEW_WEB)"
        break
      fi
      sleep 3
      waited=$((waited + 3))
    done
    if [[ -z "$NEW_WEB" || "$NEW_WEB" == "$OLD_WEB_CONTAINER" ]]; then
      log "  ❌ web НЕ пересоздан: контейнер ${OLD_WEB_CONTAINER} работает с прошлого релиза"
      log "     это значит, что новые задачи не поднялись (Swarm откатился)."
      log "     что смотреть:"
      log "       docker service ps ${STACK_NAME}_web --no-trunc | head -5"
      log "       docker service logs ${STACK_NAME}_web --tail 30"
      log "     деплой считается НЕУСПЕШНЫМ — прод остался на старой версии."
      exit 1
    fi
  fi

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

  # Режим техработ: страницы закрыты (503), health жив. Флаг — файл на общем
  # томе (его же читает web, см. middleware/maintenance.js).
  local MAINT=0
  if [[ -f "${DEPLOY_SITES_HOST_DIR:-/opt/neobrain/deployed-sites}/.maintenance" ]]; then MAINT=1; fi
  if [[ "$MAINT" == "1" ]]; then
    if [[ "$H" == "200" && "$R" == "503" && ( "$P" == "503" || "$P" == "301" ) && ( "$A" == "503" || "$A" == "301" ) ]]; then
      log "  ✅ техработы: health=$H, /=$R, /neobrain=$P, /ai-agent=$A"
    else
      log "  ⚠️ техработы: health=$H, /=$R, /neobrain=$P, /ai-agent=$A"
      docker service logs "${STACK_NAME}_web" --tail 30 2>&1 | tail -30
      exit 1
    fi
  elif [[ "$H" == "200" && "$R" == "200" && ( "$P" == "200" || "$P" == "301" ) && ( "$A" == "200" || "$A" == "301" ) ]]; then
    log "  ✅ health=$H, /=$R, /neobrain=$P, /ai-agent=$A"
  else
    log "  ⚠️ health=$H, /=$R, /neobrain=$P, /ai-agent=$A"
    docker service logs "${STACK_NAME}_web" --tail 30 2>&1 | tail -30
    exit 1
  fi
}

# --- Подготовка инфраструктуры (сеть + nginx snippets) ------------
prepare_infra() {
  log "[2.5/5] infra: overlay + nginx snippets"
  docker network create --driver overlay --attachable neobrain_sandbox_overlay 2>/dev/null || true
  if [ -d "$DEPLOY_DIR/nginx-snippets" ]; then
    cp -f "$DEPLOY_DIR"/nginx-snippets/*.conf /etc/nginx/snippets/ 2>/dev/null || true
  fi
  if [ -f "$DEPLOY_DIR/ensure-neobrain-ws.sh" ]; then
    bash "$DEPLOY_DIR/ensure-neobrain-ws.sh" || true
  fi
  # Live-конфиг nginx исторически правится не из репозитория. Перезаписываем
  # только доверенный X-Forwarded-For, чтобы клиент не подделывал IP.
  for f in /etc/nginx/sites-enabled/neobrain-site.conf /etc/nginx/sites-available/neobrain-site.conf; do
    [ -f "$f" ] || continue
    sed -i 's/\$proxy_add_x_forwarded_for/\$remote_addr/g' "$f"
  done
  if command -v nginx >/dev/null 2>&1; then
      nginx -t 2>&1 | tail -1
      systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true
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
  db_migrate
  deploy_stack
  harden_web_port
  install_firewall_unit
  wait_ready
  log "════════════════════════════════════════"
  log "  ✅ Деплой завершён"
  log "════════════════════════════════════════"
  docker stack services "$STACK_NAME"
}

main "$@"
