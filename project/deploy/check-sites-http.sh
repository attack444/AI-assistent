#!/bin/bash
# Проверяет HTTP всех live-сайтов через Nginx (пользовательский URL).
# Не триггерит передеплой. Только логирует проблемы.
set -e
LOG=/var/log/ai-helper/sites-http.log
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

LIVE=$(docker exec ai-helper-db psql -U aihelper -d neobrain -t -c "SELECT id FROM projects WHERE status = 'live';" 2>/dev/null | tr -d ' ' | grep -v '^$' || true)

[ -z "$LIVE" ] && exit 0

OK=0
BAD=0
for pid in $LIVE; do
  # Проверяем через Nginx на хосте (localhost, Host-заголовок). Не идём в Cloudflare.
  code=$(curl -sk -o /dev/null -w "%{http_code}" -m 10 --resolve neobrain.site:443:127.0.0.1 "https://neobrain.site/p/$pid/" 2>/dev/null)
  [ -z "$code" ] && code="000"
  if [ "$code" = "200" ]; then
    OK=$((OK+1))
  else
    BAD=$((BAD+1))
    log "⚠️ $pid: HTTP $code"
  fi
done

log "HTTP-проверка: $OK OK / $BAD проблемы"
