#!/usr/bin/env bash
# =============================================================================
#  db-backup-quick.sh — ручной ad-hoc дамп БД (когда нужно «сейчас»).
#
#  ПРОБЛЕМА: safe-migrate.sh делает дамп только перед миграцией. А что если
#  правишь данные вручную (INSERT/UPDATE/DELETE) или перед экспериментом?
#  Или тестируешь что-то рискованное?
#
#  РЕШЕНИЕ: одна команда — сделает дамп в /var/backups/neobrain/db_manual_*.
#  Не ротируется автоматически, хранится до ручной очистки.
#
#  Использование:
#    bash db-backup-quick.sh              # полный дамп
#    bash db-backup-quick.sh --check-only # только проверить, что данные есть
# =============================================================================
set -euo pipefail

BACKUP_DIR="/var/backups/neobrain"
DB="ai-helper-db"
DB_USER="aihelper"
DB_NAME="neobrain"

log() { echo "[$(date '+%H:%M:%S')] $*"; }

# --- Проверка данных перед дампом ----------------------------------------
log "Проверка данных в БД…"
GAMES=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM games" 2>/dev/null | tr -d ' \n' || echo "ERR")
USERS=$(docker exec "$DB" psql -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM users" 2>/dev/null | tr -d ' \n' || echo "ERR")

if [ "$GAMES" = "ERR" ] || [ "$USERS" = "ERR" ]; then
  echo "ОШИБКА: не могу подключиться к БД" >&2
  exit 1
fi

log "games=$GAMES users=$USERS"

if [ "$GAMES" -eq 0 ]; then
  echo "СТОП: games = 0 — похоже, данные уже потеряны." >&2
  echo "Не делаю дамп пустой БД. Восстанови из /var/backups/neobrain/db_*.sql.gz" >&2
  exit 2
fi

if [ "${1:-}" = "--check-only" ]; then
  echo "✓ Данные на месте (games=$GAMES users=$USERS)"
  exit 0
fi

# --- Дамп ----------------------------------------------------------------
mkdir -p "$BACKUP_DIR"
TS=$(date +%Y%m%d-%H%M%S)
DUMP="$BACKUP_DIR/db_manual_${TS}.sql.gz"

log "Дамп в $DUMP …"
docker exec "$DB" pg_dumpall -U "$DB_USER" 2>/dev/null | gzip > "$DUMP"
chmod 600 "$DUMP"
SIZE=$(du -h "$DUMP" | cut -f1)
log "OK: $DUMP ($SIZE)"

# --- Проверка целостности дампа -----------------------------------------
log "Проверка целостности…"
if gzip -t "$DUMP" 2>/dev/null; then
  log "✓ gzip ok"
else
  echo "ОШИБКА: дамп битый" >&2
  exit 3
fi

OCCURRENCES=$(zcat "$DUMP" | grep -c "ocean-2048" || echo 0)
if [ "$OCCURRENCES" -gt 0 ]; then
  log "✓ В дампе есть данные игры ($OCCURRENCES вхождений ocean-2048)"
else
  echo "ОШИБКА: в дампе нет ocean-2048 — возможно, данные потеряны" >&2
  exit 4
fi

log "=== Готово ==="
log "Дамп: $DUMP ($SIZE)"
log "Восстановление: zcat $DUMP | docker exec -i $DB psql -U $DB_USER"
