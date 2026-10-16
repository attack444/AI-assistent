#!/usr/bin/env bash
# =============================================================================
#  watchdog-alert.sh — VK-уведомления о проблемах VPS (личные сообщения админу
#  через сообщество, канал sendAdminAlert из контейнера neobrain-web).
#
#  Проверяет: сайт neobrain.site (HTTP 200), SSH (порт 22), диск, память.
#  При сбое → шлёт сообщение в VK (docker exec neobrain-web node vk.js).
#  При восстановлении → шлёт "восстановлено".
#  Работает через cron каждые 5 минут.
#
#  Требует: VK_COMMUNITY_TOKEN + VK_ADMIN_USER_ID в .env контейнера neobrain-web
#  (уже настроено и проверено: sendAdminAlert → {"ok":true,"messageId":247}).
# =============================================================================
set -uo pipefail

CONTAINER="${CONTAINER:-neobrain-web}"
CHECK_URL="${CHECK_URL:-https://neobrain.site}"
SSH_PORT="${SSH_PORT:-2222}"
STATE_FILE="${STATE_FILE:-/var/lib/watchdog-alert.state}"
DISK_WARN_PCT="${DISK_WARN_PCT:-85}"
MEM_WARN_PCT="${MEM_WARN_PCT:-90}"
# Оркестратор инцидентов (E1, единый реестр + единый VK-формат).
ORCH="${ORCH:-/opt/ai-helper/project/incident_orchestrator.py}"
COMPONENT="${COMPONENT:-alert}"   # имя сенсора в реестре
ORCH_DRY="${ORCH_DRY:-0}"          # 1 = печатать, не слать в VK

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

# Отправка в VK через готовый модуль внутри контейнера.
send_vk() {
  local msg="$1"
  docker exec "$CONTAINER" node -e "
    const { sendAdminAlert } = require('/app/src/vk.js');
    sendAdminAlert(process.env.MSG)
      .then(r => { console.log(JSON.stringify(r)); process.exit(r.ok ? 0 : 1); })
      .catch(e => { console.error(String(e)); process.exit(2); });
  " 2>/dev/null <<< "$msg" || log "!! VK send failed (msg: ${msg:0:40})"
  return 0
}

# ---------- проверки ----------
problems=""
http_code="000"
# -L: следовать редиректам (neobrain.site/ -> 301 /neobrain). Без -L
# watchdog видел 301 и считал это проблемой — ложная тревога.
# Ожидаем 2xx после редиректов.
http_code="$(curl -sL -o /dev/null -w '%{http_code}' --max-time 10 "$CHECK_URL" 2>/dev/null)"
if [[ ! "$http_code" =~ ^2[0-9][0-9]$ ]]; then
  problems+="- Сайт $CHECK_URL -> HTTP $http_code\n"
fi

ssh_ok=""
if command -v nc >/dev/null 2>&1; then
  nc -z -w 5 127.0.0.1 "$SSH_PORT" >/dev/null 2>&1 && ssh_ok="1"
elif command -v bash >/dev/null 2>&1; then
  (exec 3<>/dev/tcp/127.0.0.1/"$SSH_PORT") 2>/dev/null && ssh_ok="1" || true
  exec 3>&- 2>/dev/null || true
fi
if [[ -z "$ssh_ok" ]]; then
  problems+="- SSH (порт $SSH_PORT) не отвечает\n"
fi

disk_pct="$(df / | awk 'NR==2 {gsub(/%/,"",$5); print $5}')"
if [[ -n "${disk_pct:-}" && "$disk_pct" -ge "$DISK_WARN_PCT" ]]; then
  problems+="- Диск заполнен на $disk_pct%%\n"
fi

mem_pct=""
if command -v free >/dev/null 2>&1; then
  mem_line="$(free | awk '/Mem:/ {print $3, $2}')"
  mem_used="${mem_line%% *}"; mem_total="${mem_line##* }"
  if [[ -n "$mem_total" && "$mem_total" -gt 0 ]]; then
    mem_pct=$((mem_used * 100 / mem_total))
    if [[ "$mem_pct" -ge "$MEM_WARN_PCT" ]]; then
      problems+="- Память заполнена на $mem_pct%%\n"
    fi
  fi
fi

# ---------- состояние и уведомление (через оркестратор, единый формат) ----------
mkdir -p "$(dirname "$STATE_FILE")"
prev="$(cat "$STATE_FILE" 2>/dev/null || echo "ok")"

ORCH_EXTRA=()
if [[ "$ORCH_DRY" == "1" ]]; then
  ORCH_EXTRA+=(--dry)
fi

if [[ -n "$problems" ]]; then
  current="problem"
  # Единая строка проблем (для fingerprint — стабильно на один и тот же набор).
  problems_flat="$(printf -- "$problems" | tr '\n' ' ' | sed 's/  */ /g')"
  if [[ "$prev" != "problem" ]]; then
    # Сбой: единый формат [🟥 СБОЙ] через оркестратор.
    /usr/bin/python3 "$ORCH" report \
      --component "$COMPONENT" \
      --severity down \
      --title "Проблемы на VPS (необр. канал)" \
      --detail "$problems_flat" \
      --fingerprint "vps" \
      --action "проверка: сайт/SSH/диск/память" \
      --recheck "проверю при следующем запуске" \
      --who "watchdog-alert" \
      "${ORCH_EXTRA[@]}" >/dev/null 2>&1 || log "!! оркестратор: сбой не удалось передать"
    log "PROBLEM -> VK-уведомление через оркестратор"
  else
    log "PROBLEM (повтор, без спама)"
  fi
else
  current="ok"
  if [[ "$prev" == "problem" ]]; then
    # Восстановление: единый формат [🟩 ВОССТАНОВЛЕНО] через оркестратор.
    /usr/bin/python3 "$ORCH" recover \
      --component "$COMPONENT" \
      --fingerprint "vps" \
      --title "Всё восстановлено (необр. канал)" \
      --detail "сайт/SSH/диск/память в норме" \
      --who "watchdog-alert" \
      "${ORCH_EXTRA[@]}" >/dev/null 2>&1 || log "!! оркестратор: восстановление не удалось передать"
    log "OK -> восстановление, VK-уведомление через оркестратор"
  else
    log "OK"
  fi
fi
echo "$current" > "$STATE_FILE"
