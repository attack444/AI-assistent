#!/bin/bash
# =============================================================================
#  SYNC UPTIME MONITORS (Phase 7) — автоматическое создание мониторов
#  в Uptime-Kuma для всех live-поддоменов клиентских проектов.
#
#  Логика:
#    1. Читает /opt/neobrain/deployed-sites/.nginx-configs/*.meta.json
#    2. Берёт только status=live и непустой host
#    3. Для каждого host — проверяет в Uptime-Kuma DB (sqlite3) есть ли монитор
#    4. Если НЕТ — INSERT в monitor + monitor_notification (id=1, Telegram)
#    5. Если ЕСТЬ — пропускает (идемпотентно)
#
#  Запускается cron */5. Работает независимо от worker — worker про Uptime-Kuma
#  ничего не знает. Fallback: если Uptime-Kuma упал, при следующем прогоне доберёт.
# =============================================================================
set -u
LOG=/var/log/ai-helper/uptime-sync.log
JOBS_DIR=/opt/neobrain/deployed-sites/.nginx-configs
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

[ ! -d "$JOBS_DIR" ] && exit 0

# Проверка что Uptime-Kuma доступен
if ! docker exec uptime-kuma sqlite3 -readonly /app/data/kuma.db "SELECT 1;" >/dev/null 2>&1; then
  log "Uptime-Kuma недоступен — пропуск"
  exit 0
fi

ADDED=0
SKIPPED=0
FAILED=0

shopt -s nullglob
for meta in "$JOBS_DIR"/*.meta.json; do
  [ -f "$meta" ] || continue
  status=$(python3 -c "import json;print(json.load(open('$meta')).get('status',''))" 2>/dev/null)
  [ "$status" != "live" ] && continue
  host=$(python3 -c "import json;print(json.load(open('$meta')).get('host',''))" 2>/dev/null)
  [ -z "$host" ] && continue

  url="https://$host"

  # Экранирование одинарных кавычек для SQLite
  url_esc=$(printf '%s' "$url" | sed "s/'/''/g")
  name_raw=$(python3 -c "import json;print(json.load(open('$meta')).get('slug',''))" 2>/dev/null)
  [ -z "$name_raw" ] && name_raw="$host"
  name="$name_raw ($host)"
  name_esc=$(printf '%s' "$name" | sed "s/'/''/g")

  # Проверка: есть ли уже монитор с таким url
  existing=$(docker exec uptime-kuma sqlite3 -readonly /app/data/kuma.db \
    "SELECT COUNT(*) FROM monitor WHERE url='$url_esc';" 2>/dev/null | tr -d ' ')

  if [ "$existing" = "1" ]; then
    SKIPPED=$((SKIPPED+1))
    continue
  fi

  # INSERT monitor + monitor_notification (id=1, Telegram)
  sql="INSERT INTO monitor (name, active, user_id, interval, url, type, weight, maxretries, accepted_statuscodes_json, retry_interval) VALUES ('$name_esc', 1, 1, 60, '$url_esc', 'http', 2000, 2, '[\"200-299\"]', 60);
INSERT INTO monitor_notification (monitor_id, notification_id) VALUES (last_insert_rowid(), 1);"

  if echo "$sql" | docker exec -i uptime-kuma sqlite3 /app/data/kuma.db 2>>"$LOG"; then
    log "✅ добавлен монитор: $url"
    ADDED=$((ADDED+1))
  else
    log "⚠️  ОШИБКА: $url"
    FAILED=$((FAILED+1))
  fi
done
shopt -u nullglob

[ "$ADDED" -gt 0 ] || [ "$FAILED" -gt 0 ] && log "Итого: +$ADDED новых, $SKIPPED уже было, $FAILED ошибок"

exit 0
