#!/usr/bin/env bash
# =============================================================================
#  safe-migrate.sh — безопасная обёртка над prisma migrate deploy.
#
#  ЗАЧЕМ: 15 октября 2026 мы потеряли все данные из-за неосторожной команды
#  prisma migrate diff. Этот скрипт делает три вещи, чтобы такое не повторилось:
#    1) Проверяет, что в БД есть данные (games > 0). Если нет — отказывается
#       работать (значит, кто-то уже всё сломал, не надо усугублять).
#    2) Делает свежий дамп в /tmp/pre-migration-YYYYMMDD-HHMMSS.sql.gz
#       ПЕРЕД тем как что-то менять.
#    3) Только потом запускает prisma migrate deploy.
#
#  Запуск:  bash /opt/ai-helper/project/deploy/safe-migrate.sh
# =============================================================================
set -euo pipefail

DB="ai-helper-db"
DB_USER="aihelper"
DB_NAME="neobrain"
LOG="/var/log/ai-helper/safe-migrate.log"
mkdir -p "$(dirname "$LOG")"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

log "=== safe-migrate.sh старт ==="

# --- 1. Проверка данных ------------------------------------------------
GAMES=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM games;" 2>/dev/null || echo "ERR")
USERS=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM users;" 2>/dev/null || echo "ERR")
log "games=$GAMES users=$USERS"

if [ "$GAMES" = "ERR" ] || [ "$USERS" = "ERR" ]; then
  log "ОШИБКА: не могу подключиться к БД. Проверь что контейнер $DB запущен."
  exit 1
fi

if [ "$GAMES" -lt 1 ]; then
  log "СТОП: таблица games пуста (0 записей). Кто-то уже сломал данные."
  log "Не мигрируем. Сначала восстанови из /var/backups/neobrain/."
  exit 2
fi

if [ "$USERS" -lt 1 ]; then
  log "СТОП: таблица users пуста. Возможно, потеря клиентов."
  exit 2
fi

# --- 2. Свежий дамп ПЕРЕД миграцией -----------------------------------
DUMP="/tmp/pre-migration-$(date +%Y%m%d-%H%M%S).sql.gz"
log "Дамп в $DUMP ..."
docker exec "$DB" pg_dumpall -U "$DB_USER" | gzip > "$DUMP"
chmod 600 "$DUMP"
SIZE=$(du -h "$DUMP" | cut -f1)
log "OK: дамп готов ($SIZE)"

# --- 3. Миграция -------------------------------------------------------
log "Запуск prisma migrate deploy ..."
if docker exec neobrain-web sh -c 'cd /app && npx prisma migrate deploy --schema=prisma/schema.prisma' 2>&1 | tee -a "$LOG"; then
  log "OK: миграция применена"
else
  log "ОШИБКА: миграция упала. Дамп сохранён: $DUMP"
  exit 3
fi

log "=== safe-migrate.sh завершён успешно ==="
exit 0
