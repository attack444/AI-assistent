#!/bin/bash
# Проверяет HTTP всех live-сайтов.
#  - static: через /p/<id>/ (nginx alias)
#  - dynamic: через <slug>.neobrain.site (nginx proxy_pass → web → app-<id>)
# Следует редиректам (curl -L), алертит через incident_orchestrator при падении/восстановлении.
set -uo pipefail

LOG=/var/log/ai-helper/sites-http.log
STATE_DIR=/var/lib/ai-helper/sites-state
ORCH=/opt/ai-helper/project/incident_orchestrator.py
ORCH_DRY="${ORCH_DRY:-0}"

mkdir -p "$(dirname "$LOG")" "$STATE_DIR"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

ORCH_EXTRA=()
if [[ "$ORCH_DRY" == "1" ]]; then
  ORCH_EXTRA+=(--dry)
fi

# id|type|slug|name
LIVE=$(docker exec ai-helper-db psql -U aihelper -d neobrain -t -c \
  "SELECT id || '|' || type || '|' || COALESCE(slug,'') || '|' || name FROM projects WHERE status = 'live';" \
  2>/dev/null | tr -d '\r' | sed 's/^ *//;s/ *$//' | grep -v '^$' || true)

[ -z "$LIVE" ] && exit 0

OK=0
BAD=0
while IFS='|' read -r pid ptype slug pname; do
  [ -z "$pid" ] && continue
  
  if [ "$ptype" = "dynamic" ]; then
    if [ -z "$slug" ]; then
      log "ℹ️  dynamic $pid: нет slug — пропуск"
      continue
    fi
    host="$slug.neobrain.site"
    url="https://$host/"
  else
    host="neobrain.site"
    url="https://$host/p/$pid/"
  fi

  # -L: следуем редиректам (302 -> /console/ -> 200)
  code=$(curl -skL -o /dev/null -w "%{http_code}" -m 10 --resolve "$host:443:127.0.0.1" "$url" 2>/dev/null)
  [ -z "$code" ] && code="000"

  state_file="$STATE_DIR/$pid"
  prev="$(cat "$state_file" 2>/dev/null || echo 'ok')"

  if [[ "$code" =~ ^2[0-9][0-9]$ ]]; then
    OK=$((OK+1))
    if [ "$prev" = "problem" ]; then
      log "✅ $pid ($pname): восстановлен (HTTP $code)"
      /usr/bin/python3 "$ORCH" recover \
        --component sites \
        --fingerprint "site:$pid" \
        --title "Сайт восстановлен: $pname" \
        --detail "HTTP $code" \
        --who "check-sites-http" \
        "${ORCH_EXTRA[@]}" >/dev/null 2>&1 || log "!! оркестратор: recover не удался"
      echo "ok" > "$state_file"
    fi
  else
    BAD=$((BAD+1))
    log "⚠️ $pid ($pname) ($ptype): HTTP $code — $url"
    if [ "$prev" = "ok" ]; then
      /usr/bin/python3 "$ORCH" report \
        --component sites \
        --severity down \
        --fingerprint "site:$pid" \
        --title "Сайт лежит: $pname" \
        --detail "HTTP $code" \
        --url "$url" \
        --action "проверка HTTP" \
        --recheck "при следующем запуске (5 мин)" \
        --who "check-sites-http" \
        "${ORCH_EXTRA[@]}" >/dev/null 2>&1 || log "!! оркестратор: report не удался"
      echo "problem" > "$state_file"
    fi
  fi
done <<< "$LIVE"

log "HTTP-проверка: $OK OK / $BAD проблемы"
