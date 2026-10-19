#!/bin/bash
# Проверяет HTTP всех live-сайтов через Nginx (localhost:8080/p/<id>/).
# Не триггерит передеплой (это делало хуже — AI без баланса возвращает заглушки).
# Только логирует проблемы.
set -e
LOG=/var/log/ai-helper/sites-http.log
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

LIVE=$(docker exec ai-helper-db psql -U aihelper -d neobrain -t -c "SELECT id FROM projects WHERE status = 'live';" 2>/dev/null | tr -d ' ' | grep -v '^$' || true)

[ -z "$LIVE" ] && exit 0

OK=0
BAD=0
for pid in $LIVE; do
  # Localhost через deployProxy (MODE=static) — видит файлы с диска.
  code=$(curl -s -o /dev/null -w "%{http_code}" -m 5 -H "Host: neobrain.site" "http://127.0.0.1:8080/p/$pid/" 2>/dev/null || echo "000")
  if [ "$code" = "200" ]; then
    OK=$((OK+1))
  else
    BAD=$((BAD+1))
    log "⚠️ $pid: HTTP $code"
  fi
done

log "HTTP-проверка: $OK OK / $BAD проблемы"
