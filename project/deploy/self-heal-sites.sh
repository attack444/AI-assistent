#!/bin/bash
# Self-heal для static/dynamic проектов.
# Static: проверяем файлы на диске. Если файлы есть — НЕ трогаем.
# Dynamic: проверяем контейнер. Если нет — логируем (без авто-рестарта).
set -e
LOG=/var/log/ai-helper/self-heal.log
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

log "=== Self-heal старт ==="

LIVE=$(docker exec ai-helper-db psql -U aihelper -d neobrain -t -c "SELECT id || '|' || type FROM projects WHERE status = 'live';" 2>/dev/null | tr -d ' ' | grep -v '^$' || true)

[ -z "$LIVE" ] && { log "Нет live-проектов"; exit 0; }

STATIC_OK=0
STATIC_BAD=0
DYNAMIC_OK=0
DYNAMIC_BAD=0

while IFS='|' read -r pid ptype; do
  [ -z "$pid" ] && continue
  if [ "$ptype" = "static" ]; then
    if [ -f "/opt/neobrain/deployed-sites/$pid/index.html" ]; then
      STATIC_OK=$((STATIC_OK+1))
    else
      STATIC_BAD=$((STATIC_BAD+1))
      log "⚠️ static $pid: НЕТ index.html на диске"
    fi
  elif [ "$ptype" = "dynamic" ]; then
    if docker ps --format '{{.Names}}' | grep -q "^site-$pid$"; then
      DYNAMIC_OK=$((DYNAMIC_OK+1))
    else
      DYNAMIC_BAD=$((DYNAMIC_BAD+1))
      log "⚠️ dynamic $pid: контейнер site-$pid не запущен"
    fi
  fi
done <<< "$LIVE"

log "Static: $STATIC_OK OK / $STATIC_BAD проблемы"
log "Dynamic: $DYNAMIC_OK OK / $DYNAMIC_BAD проблемы"
log "=== Self-heal завершён ==="
