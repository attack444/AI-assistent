#!/bin/bash
# =============================================================================
#  CIRCUIT BREAKER для dynamic app-контейнеров (Phase 6.3).
#
#  Мониторит RestartCount всех контейнеров с label neobrain.app=1.
#  Если за один прогон (5 минут) RestartCount вырос на ≥3 — значит приложение
#  циклически крашится. Действия:
#    1. docker update --restart=no  (отключаем автоперезапуск)
#    2. docker stop                 (останавливаем контейнер)
#    3. UPDATE projects SET status='error', lastError='...'
#    4. POST /api/webhook/task-done (алерт админу + письмо владельцу)
#
#  При следующем редеплое worker снова сделает `docker run --restart always`,
#  так что состояние обратимо.
# =============================================================================
set -u
LOG=/var/log/ai-helper/circuit-breaker.log
STATE_DIR=/var/lib/neobrain/circuit
mkdir -p "$(dirname "$LOG")" "$STATE_DIR"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

# Загружаем env (TASK_NOTIFY_TOKEN) — сначала project/.env, потом neobrain/.env
for envf in /opt/ai-helper/project/.env /opt/ai-helper/neobrain/.env; do
  if [ -f "$envf" ]; then
    set -a; . "$envf"; set +a
  fi
done
TOKEN="${TASK_NOTIFY_TOKEN:-}"

# Только запущенные app-* контейнеры (остановленные circuit breaker уже обработал)
CONTAINERS=$(docker ps --filter "label=neobrain.app=1" --format '{{.Names}}' 2>/dev/null || true)
if [ -z "$CONTAINERS" ]; then
  exit 0
fi

for name in $CONTAINERS; do
  case "$name" in
    app-*) ;;
    *) continue ;;
  esac
  project_id="${name#app-}"
  rc=$(docker inspect "$name" --format '{{.RestartCount}}' 2>/dev/null || echo "")
  [ -z "$rc" ] && continue

  state_file="$STATE_DIR/${project_id}.count"
  prev=0
  [ -f "$state_file" ] && prev=$(cat "$state_file" 2>/dev/null || echo 0)
  delta=$((rc - prev))
  echo "$rc" > "$state_file"

  if [ "$delta" -ge 3 ]; then
    log "⚠️  $name: RestartCount +$delta за 5 мин (было $prev, стало $rc) — CIRCUIT BREAKER"
    docker update --restart=no "$name" >/dev/null 2>&1 || true
    docker stop "$name" >/dev/null 2>&1 || true
    docker exec ai-helper-db psql -U aihelper -d neobrain -c "UPDATE projects SET status='error', \"lastError\"='Circuit breaker: контейнер перезапускался $delta раз за 5 мин и остановлен. Проверьте логи и передеплойте.' WHERE id='$project_id';" >/dev/null 2>&1 || true
    if [ -n "$TOKEN" ]; then
      curl -sS -X POST http://127.0.0.1:8080/api/webhook/task-done \
        -H "Content-Type: application/json" \
        -H "x-task-notify-token: $TOKEN" \
        -d "{\"task\":\"circuit-breaker\",\"projectId\":\"$project_id\",\"status\":\"error\",\"title\":\"Circuit breaker: $name остановлен\",\"detail\":\"RestartCount +$delta за 5 минут. Автоперезапуск отключён, контейнер остановлен. Передеплойте после исправления кода.\"}" >/dev/null 2>&1 || true
      log "   → алерт отправлен"
    fi
  fi
done
