#!/usr/bin/env bash
# =============================================================================
#  check-db-alive.sh — мониторинг критичных таблиц БД.
#
#  Раз в 30 минут (через cron) проверяет, что в ключевых таблицах есть данные.
#  Если games=0 или users=0 — пишет в лог + опционально в Telegram.
#
#  Зачем: 15 октября 2026 данные пропали, а мы заметили только через 2 дня.
#  Этот скрипт увидит проблему за 30 минут.
# =============================================================================
set -uo pipefail

DB="ai-helper-db"
DB_USER="aihelper"
DB_NAME="neobrain"
LOG="/var/log/ai-helper/db-health.log"
mkdir -p "$(dirname "$LOG")"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

# Telegram (опционально). Задать в env: TG_BOT_TOKEN, TG_CHAT_ID.
TG_BOT_TOKEN="${TG_BOT_TOKEN:-}"
TG_CHAT_ID="${TG_CHAT_ID:-}"

alert() {
  local msg="$1"
  log "ALERT: $msg"
  if [ -n "$TG_BOT_TOKEN" ] && [ -n "$TG_CHAT_ID" ]; then
    curl -s -X POST "https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage" \
      -d "chat_id=${TG_CHAT_ID}" \
      -d "text=🚨 5mb2/neobrain: ${msg}" >/dev/null 2>&1 || true
  fi
}

# Проверяем, что контейнер жив.
if ! docker inspect -f '{{.State.Running}}' "$DB" 2>/dev/null | grep -q true; then
  alert "Контейнер $DB не запущен!"
  exit 1
fi

# --- Сбор метрик --------------------------------------------------------
GAMES=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM games;" 2>/dev/null || echo "ERR")
USERS=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM users;" 2>/dev/null || echo "ERR")
GAME_USERS=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM game_users;" 2>/dev/null || echo "ERR")

if [ "$GAMES" = "ERR" ] || [ "$USERS" = "ERR" ]; then
  alert "Не могу прочитать таблицы БД (games=$GAMES users=$USERS)"
  exit 1
fi

log "games=$GAMES users=$USERS game_users=$GAME_USERS"

# --- Проверки -----------------------------------------------------------
FAIL=0
if [ "$GAMES" -lt 1 ]; then
  alert "games = 0! Потерян контент сайта 5mb2.ru. Срочно проверить!"
  FAIL=1
fi
if [ "$USERS" -lt 1 ]; then
  alert "users = 0! Потеряны клиенты NeoBrain. Срочно проверить!"
  FAIL=1
fi

if [ "$FAIL" -eq 0 ]; then
  exit 0
fi
exit 2
