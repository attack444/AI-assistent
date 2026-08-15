#!/usr/bin/env bash
# =============================================================================
#  backup_neobrain.sh — ночной бэкап платформы NeoBrain/5MB2.
#
#  Что делает:
#    1) pg_dumpall внутри контейнера Postgres (все базы: aihelper + neobrain,
#       плюс роли) — через `docker exec`, не нужен psql на хосте.
#    2) Архивирует данные игровых проектов 5mb2.ru, которых НЕТ в git:
#       - DEPLOY_SITES_DIR — сайты, задеплоенные клиентами (см. DEPLOY_SANDBOX.md)
#       - GAMES_UPLOADS_VOLUME — обложки игр/APK-билды (Docker volume, multer)
#       - LEGACY_SITES_DIR — старые файлы 5mb2.ru (WordPress-эра), если остались
#    3) Один комплект бэкапов с ФИКСИРОВАННЫМИ именами: каждый запуск просто
#       перезаписывает предыдущий (db_latest.sql.gz + games_data_latest.tar.gz).
#       Запись атомарная (через .tmp + mv). Облако и Telegram не используются.
#    4) Автоматически удаляет устаревшие timestamp-бэкапы (переход на новую схему).
#
#  Запуск вручную:  bash backup_neobrain.sh
#  Cron (03:00 каждую ночь) — см. install-backup-cron.sh.
# =============================================================================
set -uo pipefail # без -e: одна неудавшаяся команда не должна прерывать логику

BACKUP_DIR="${BACKUP_DIR:-/var/backups/neobrain}"
mkdir -p "$BACKUP_DIR"

DB_CONTAINER="${DB_CONTAINER:-ai-helper-db}"
DB_SUPERUSER="${DB_SUPERUSER:-${POSTGRES_USER:-aihelper}}"

DEPLOY_SITES_DIR="${DEPLOY_SITES_DIR:-/opt/neobrain/deployed-sites}"
GAMES_UPLOADS_VOLUME="${GAMES_UPLOADS_VOLUME:-neobrain_uploads}"
LEGACY_SITES_DIR="${LEGACY_SITES_DIR:-/var/ai-helper/sites/5mb2}"

DUMP_FILE="$BACKUP_DIR/db_latest.sql.gz"
DATA_ARCHIVE="$BACKUP_DIR/games_data_latest.tar.gz"

STATUS_OK=1
ERRORS=()
log() { echo "[$(date '+%H:%M:%S')] $*"; }

# --- 0) чистим устаревшие timestamp-бэкапы (переход на схему одного файла) --
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "db_20*.sql.gz" -o -name "games_data_20*.tar.gz" \) -delete 2>/dev/null

# --- 1) pg_dumpall (все базы + роли одним файлом) ---------------------------
log "pg_dumpall из контейнера $DB_CONTAINER (пользователь $DB_SUPERUSER)…"
PG_ERR="$BACKUP_DIR/.pgdump_err"
if command -v docker >/dev/null 2>&1 && docker exec "$DB_CONTAINER" \
    pg_dumpall -U "$DB_SUPERUSER" 2>"$PG_ERR" | gzip >"$DUMP_FILE.tmp"; then
  mv -f "$DUMP_FILE.tmp" "$DUMP_FILE"
  DUMP_SIZE="$(du -h "$DUMP_FILE" 2>/dev/null | cut -f1)"
  log "OK: $DUMP_FILE ($DUMP_SIZE)"
else
  STATUS_OK=0
  ERRORS+=("pg_dumpall упал: $(tail -3 "$PG_ERR" 2>/dev/null | tr '\n' ' ')")
  rm -f "$DUMP_FILE.tmp"
fi
rm -f "$PG_ERR"

# --- 2) архив данных игровых проектов, которых нет в git ---------------------
log "Собираю архив данных 5mb2 (деплой-сайты + обложки/APK + легаси)…"
EXPORT_DIR="$BACKUP_DIR/.export"
mkdir -p "$EXPORT_DIR"
FOUND_ANY=0

if [ -d "$DEPLOY_SITES_DIR" ]; then
  cp -a "$DEPLOY_SITES_DIR" "$EXPORT_DIR/deployed-sites" 2>/dev/null && FOUND_ANY=1
fi
if command -v docker >/dev/null 2>&1 && docker volume inspect "$GAMES_UPLOADS_VOLUME" >/dev/null 2>&1; then
  mkdir -p "$EXPORT_DIR/uploads"
  if docker run --rm -v "${GAMES_UPLOADS_VOLUME}:/uploads:ro" -v "${EXPORT_DIR}/uploads:/export" alpine \
      sh -c "cp -a /uploads/. /export/ 2>/dev/null"; then
    FOUND_ANY=1
  fi
fi
if [ -d "$LEGACY_SITES_DIR" ]; then
  cp -a "$LEGACY_SITES_DIR" "$EXPORT_DIR/legacy-5mb2" 2>/dev/null && FOUND_ANY=1
fi

if [ "$FOUND_ANY" -eq 1 ]; then
  if tar czf "$DATA_ARCHIVE.tmp" -C "$EXPORT_DIR" . 2>>"$BACKUP_DIR/.tar_err"; then
    mv -f "$DATA_ARCHIVE.tmp" "$DATA_ARCHIVE"
    ARCHIVE_SIZE="$(du -h "$DATA_ARCHIVE" 2>/dev/null | cut -f1)"
    log "OK: $DATA_ARCHIVE ($ARCHIVE_SIZE)"
  else
    STATUS_OK=0
    ERRORS+=("tar игровых данных упал: $(tail -3 "$BACKUP_DIR/.tar_err" 2>/dev/null | tr '\n' ' ')")
    rm -f "$DATA_ARCHIVE.tmp"
  fi
else
  log "не нашёл ни один из источников данных (DEPLOY_SITES_DIR/GAMES_UPLOADS_VOLUME/LEGACY_SITES_DIR) — архив данных пропущен"
fi
rm -rf "$EXPORT_DIR" "$BACKUP_DIR/.tar_err"

# --- 3) итог ----------------------------------------------------------------
if [ "$STATUS_OK" -eq 1 ]; then
  echo "Бэкап NeoBrain успешен: $DUMP_FILE + $DATA_ARCHIVE"
  exit 0
else
  echo "Бэкап NeoBrain — ЕСТЬ ПРОБЛЕМЫ:" >&2
  printf '• %s\n' "${ERRORS[@]}" >&2
  exit 1
fi
