#!/usr/bin/env bash
# =============================================================================
#  check-5xx.sh — мониторинг 5xx ошибок в nginx.
#
#  Раз в 30 минут считает кол-во HTTP 5xx в access.log за окно WINDOW_MIN.
#  Если > THRESHOLD — алерт через оркестратор (VK-уведомление админу).
#
#  Зачем: 5xx = что-то сломано (web упал, таймауты, ошибки на бэке).
#  Uptime-Kuma ловит "сайт недоступен", но НЕ ловит "сайт работает, но
#  10% запросов падают с 500".
#
#  Реализация: подсчёт через awk (парсит 100k строк за доли секунды).
#  Первая версия была циклом bash+date-d по каждой строке — вешала сервер.
# =============================================================================
set -uo pipefail

LOG="/var/log/nginx/access.log"
HEALTH_LOG="/var/log/ai-helper/http-errors.log"
STATE_FILE="/var/lib/check-5xx.state"
ORCH="${ORCH:-/opt/ai-helper/project/incident_orchestrator.py}"
COMPONENT="http-errors"
THRESHOLD="${THRESHOLD:-50}"
WINDOW_MIN="${WINDOW_MIN:-30}"

mkdir -p "$(dirname "$HEALTH_LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$HEALTH_LOG"; }

if [ ! -r "$LOG" ]; then
  log "WARN: $LOG недоступен для чтения"
  exit 1
fi

# --- Cutoff в формате nginx: [DD/Mon/YYYY:HH:MM --------------------------
# Сравнение строк лексикографически: nginx-лог содержит [16/Oct/2026:23:41:03
# и для одного месяца/года строки сортируются правильно. Окно 30 мин не
# пересекает границу месяца/года при обычной работе — исключения ловим
# редким случаем (тогда просто 0).
CUTOFF_STR="$(date -d "$WINDOW_MIN minutes ago" '+%d/%b/%Y:%H:%M')"

COUNT="$(
  awk -v cutoff="$CUTOFF_STR" '
    {
      # $0 = вся строка. Поле $4 = "[16/Oct/2026:23:41:03" (без секунд)
      ts = substr($4, 2, 17)   # "16/Oct/2026:23:41"
      if (ts >= cutoff) {
        if ($9 ~ /^5[0-9][0-9]$/) count++
      }
    }
    END { print count+0 }
  ' "$LOG"
)"

log "5xx за ${WINDOW_MIN}м: $COUNT (порог $THRESHOLD)"

# --- Состояние -----------------------------------------------------------
mkdir -p "$(dirname "$STATE_FILE")"
prev="$(cat "$STATE_FILE" 2>/dev/null || echo 'ok')"

if [ "$COUNT" -gt "$THRESHOLD" ]; then
  current="problem"
  if [ "$prev" != "problem" ]; then
    log "PROBLEM: 5xx=$COUNT > $THRESHOLD — уведомляю оркестратор"
    /usr/bin/python3 "$ORCH" report \
      --component "$COMPONENT" \
      --severity degradation \
      --title "Много 5xx ошибок на сайтах" \
      --detail "За ${WINDOW_MIN}м: $COUNT ответов 5xx (порог $THRESHOLD). Проверь docker logs neobrain-web и nginx error.log." \
      --fingerprint "5xx" \
      --action "docker logs neobrain-web 2>&1 | tail -50" \
      --recheck "проверю через ${WINDOW_MIN}м" \
      --who "check-5xx" >/dev/null 2>&1 || log "!! оркестратор не ответил"
  else
    log "PROBLEM (повтор, без спама)"
  fi
else
  current="ok"
  if [ "$prev" == "problem" ]; then
    log "OK: 5xx вернулись в норму ($COUNT)"
    /usr/bin/python3 "$ORCH" recover \
      --component "$COMPONENT" \
      --fingerprint "5xx" \
      --title "5xx в норме" \
      --detail "За ${WINDOW_MIN}м: $COUNT (порог $THRESHOLD)" \
      --who "check-5xx" >/dev/null 2>&1 || log "!! оркестратор не ответил"
  else
    log "OK"
  fi
fi
echo "$current" > "$STATE_FILE"
