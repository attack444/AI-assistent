#!/bin/bash
# Авто-фикс статусов ТОЛЬКО для static: если файлы есть и HTTP 200, но
# статус 'error' — ставим 'live'. Dynamic не трогаем (там нужен контейнер).
set -e
LOG=/var/log/ai-helper/auto-fix.log
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

ERRORS=$(docker exec ai-helper-db psql -U aihelper -d neobrain -t -c "SELECT id FROM projects WHERE status = 'error' AND type = 'static';" 2>/dev/null | tr -d ' ' | grep -v '^$' || true)

[ -z "$ERRORS" ] && exit 0

FIXED=0
for pid in $ERRORS; do
  if [ -f "/opt/neobrain/deployed-sites/$pid/index.html" ]; then
    code=$(curl -s -o /dev/null -w "%{http_code}" -m 5 -H "Host: neobrain.site" "http://127.0.0.1:8080/p/$pid/" 2>/dev/null || echo "000")
    if [ "$code" = "200" ]; then
      log "✅ $pid: файлы есть, HTTP 200 → live"
      docker exec ai-helper-db psql -U aihelper -d neobrain -c "UPDATE projects SET status = 'live', \"lastError\" = NULL WHERE id = '$pid';" >/dev/null
      FIXED=$((FIXED+1))
    fi
  fi
done

[ "$FIXED" -gt 0 ] && log "✅ Исправлено: $FIXED"
