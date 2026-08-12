#!/usr/bin/env bash
# Ставит cron для vps_monitor.py (раз в час) + один прогон сейчас.
#   sudo bash project/deploy/install-vps-monitor.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MONITOR="$PROJECT_DIR/vps_monitor.py"
chmod +x "$MONITOR" 2>/dev/null || true

PYTHON_BIN="$(command -v python3 || true)"
if [[ -z "$PYTHON_BIN" ]]; then
  echo "[!!] python3 не найден"
  exit 1
fi

LOG_DIR="${VPS_MONITOR_LOG_DIR:-/var/log/ai-helper}"
mkdir -p "$LOG_DIR" 2>/dev/null || LOG_DIR="/tmp"
LOG="$LOG_DIR/vps_monitor.log"
ENV_FILE="$PROJECT_DIR/.env"

# Cron не читает .env сам — подгружаем его переменные перед запуском скрипта
# (TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_CHAT_ID, VPS_MONITOR_* и т.д.).
LINE="0 * * * * [ -f $ENV_FILE ] && set -a && . $ENV_FILE && set +a; $PYTHON_BIN $MONITOR >>$LOG 2>&1"

if command -v crontab >/dev/null 2>&1; then
  TMP="$(mktemp)"
  crontab -l 2>/dev/null | grep -v 'vps_monitor.py' >"$TMP" || true
  echo "$LINE" >>"$TMP"
  crontab "$TMP"
  rm -f "$TMP"
  echo "[OK] cron: vps_monitor.py каждый час → $LOG"
else
  echo "[!!] crontab нет — добавь вручную:"
  echo "$LINE"
fi

echo "[>>] Первый прогон…"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi
"$PYTHON_BIN" "$MONITOR" || true
echo "[OK] лог: $LOG"
