#!/usr/bin/env bash
# Ставит cron на backup_neobrain.sh каждую ночь в 03:00 + один прогон сейчас.
#   sudo bash project/deploy/install-backup-cron.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_SCRIPT="$SCRIPT_DIR/backup_neobrain.sh"
chmod +x "$BACKUP_SCRIPT" 2>/dev/null || true

LOG_DIR="${BACKUP_LOG_DIR:-/var/log/ai-helper}"
mkdir -p "$LOG_DIR" 2>/dev/null || LOG_DIR="/tmp"
LOG="$LOG_DIR/backup_neobrain.log"
ENV_FILE="$PROJECT_DIR/.env"

# Cron не читает .env сам — подгружаем переменные (RCLONE_REMOTE/WEBDAV_*/
# TELEGRAM_*/DB_CONTAINER и т.д.) перед запуском скрипта.
LINE="0 3 * * * [ -f $ENV_FILE ] && set -a && . $ENV_FILE && set +a; bash $BACKUP_SCRIPT >>$LOG 2>&1"

if command -v crontab >/dev/null 2>&1; then
  TMP="$(mktemp)"
  crontab -l 2>/dev/null | grep -v 'backup_neobrain.sh' >"$TMP" || true
  echo "$LINE" >>"$TMP"
  crontab "$TMP"
  rm -f "$TMP"
  echo "[OK] cron: backup_neobrain.sh каждую ночь в 03:00 → $LOG"
else
  echo "[!!] crontab нет — добавь вручную:"
  echo "$LINE"
fi

echo "[>>] Первый прогон сейчас…"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi
bash "$BACKUP_SCRIPT" || true
echo "[OK] лог: $LOG"
