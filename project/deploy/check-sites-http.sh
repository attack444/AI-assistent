#!/bin/bash
# Проверяет HTTP всех live-сайтов.
#  - static: через /p/<id>/ (nginx alias)
#  - dynamic: через <slug>.neobrain.site (nginx proxy_pass → web → app-<id>)
# Не триггерит передеплой. Только логирует проблемы.
set -e
LOG=/var/log/ai-helper/sites-http.log
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

# id|type|slug
LIVE=$(docker exec ai-helper-db psql -U aihelper -d neobrain -t -c "SELECT id || '|' || type || '|' || COALESCE(slug,'') FROM projects WHERE status = 'live';" 2>/dev/null | tr -d ' ' | grep -v '^$' || true)

[ -z "$LIVE" ] && exit 0

OK=0
BAD=0
while IFS='|' read -r pid ptype slug; do
  [ -z "$pid" ] && continue
  if [ "$ptype" = "dynamic" ]; then
    if [ -z "$slug" ]; then
      log "ℹ️  dynamic $pid: нет slug — пропуск"
      continue
    fi
    host="$slug.neobrain.site"
    code=$(curl -sk -o /dev/null -w "%{http_code}" -m 10 --resolve "$host:443:127.0.0.1" "https://$host/" 2>/dev/null)
  else
    code=$(curl -sk -o /dev/null -w "%{http_code}" -m 10 --resolve neobrain.site:443:127.0.0.1 "https://neobrain.site/p/$pid/" 2>/dev/null)
  fi
  [ -z "$code" ] && code="000"
  if [ "$code" = "200" ]; then
    OK=$((OK+1))
  else
    BAD=$((BAD+1))
    log "⚠️ $pid ($ptype): HTTP $code"
  fi
done <<< "$LIVE"

log "HTTP-проверка: $OK OK / $BAD проблемы"
