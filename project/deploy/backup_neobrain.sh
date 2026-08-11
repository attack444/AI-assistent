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
#    3) Загружает оба архива в облако через rclone (Яндекс.Диск / Облако Mail.ru
#       по WebDAV, S3 — rclone поддерживает все три одним и тем же способом) —
#       либо, если rclone не установлен, напрямую по WebDAV через curl PUT.
#    4) Чистит локальные бэкапы старше LOCAL_RETENTION_DAYS дней.
#    5) Отчёт (успех или ошибка) — в Telegram админу.
#
#  Запуск вручную:  bash backup_neobrain.sh
#  Cron (03:00 каждую ночь) — см. install-backup-cron.sh.
#
#  Настройка облака (выбери один вариант):
#    A) rclone (рекомендуется — Яндекс.Диск/Mail.ru по WebDAV или S3):
#       1. apt install rclone (или https://rclone.org/install/)
#       2. rclone config  → создать remote (тип webdav для Яндекс.Диска/Mail.ru,
#          или тип s3 для S3-совместимого хранилища)
#       3. В .env: RCLONE_REMOTE=yandex:neobrain-backups
#    B) Прямой WebDAV без rclone (проще, но без ретраев/сжатия трафика):
#       В .env: WEBDAV_URL=https://webdav.yandex.ru/neobrain-backups
#               WEBDAV_USER=... WEBDAV_PASSWORD=...
# =============================================================================
set -uo pipefail # без -e: одна неудавшаяся команда не должна прерывать отчёт

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/neobrain}"
mkdir -p "$BACKUP_DIR"

DB_CONTAINER="${DB_CONTAINER:-ai-helper-db}"
DB_SUPERUSER="${DB_SUPERUSER:-${POSTGRES_USER:-aihelper}}"

DEPLOY_SITES_DIR="${DEPLOY_SITES_DIR:-/opt/neobrain/deployed-sites}"
GAMES_UPLOADS_VOLUME="${GAMES_UPLOADS_VOLUME:-neobrain_uploads}"
LEGACY_SITES_DIR="${LEGACY_SITES_DIR:-/var/ai-helper/sites/5mb2}"

LOCAL_RETENTION_DAYS="${LOCAL_RETENTION_DAYS:-7}"

DUMP_FILE="$BACKUP_DIR/db_${TIMESTAMP}.sql.gz"
DATA_ARCHIVE="$BACKUP_DIR/games_data_${TIMESTAMP}.tar.gz"

TELEGRAM_BOT_TOKEN="${TELEGRAM_BOT_TOKEN:-}"
TELEGRAM_ADMIN_CHAT_ID="${TELEGRAM_ADMIN_CHAT_ID:-}"

STATUS_OK=1
ERRORS=()
log() { echo "[$(date '+%H:%M:%S')] $*"; }

send_telegram() {
  local msg="$1"
  if [ -z "$TELEGRAM_BOT_TOKEN" ] || [ -z "$TELEGRAM_ADMIN_CHAT_ID" ]; then
    log "[telegram] TELEGRAM_BOT_TOKEN/TELEGRAM_ADMIN_CHAT_ID не заданы — отчёт не отправлен"
    return
  fi
  curl -s -m 15 -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
    -d "chat_id=${TELEGRAM_ADMIN_CHAT_ID}" \
    --data-urlencode "text=${msg}" >/dev/null || log "[telegram] не удалось отправить отчёт"
}

# --- 1) pg_dumpall (все базы + роли одним файлом) ---------------------------
log "pg_dumpall из контейнера $DB_CONTAINER (пользователь $DB_SUPERUSER)…"
PG_ERR="$BACKUP_DIR/.pgdump_err_${TIMESTAMP}"
if command -v docker >/dev/null 2>&1 && docker exec "$DB_CONTAINER" \
    pg_dumpall -U "$DB_SUPERUSER" 2>"$PG_ERR" | gzip >"$DUMP_FILE"; then
  DUMP_SIZE="$(du -h "$DUMP_FILE" 2>/dev/null | cut -f1)"
  log "OK: $DUMP_FILE ($DUMP_SIZE)"
else
  STATUS_OK=0
  ERRORS+=("pg_dumpall упал: $(tail -3 "$PG_ERR" 2>/dev/null | tr '\n' ' ')")
  rm -f "$DUMP_FILE"
fi
rm -f "$PG_ERR"

# --- 2) архив данных игровых проектов, которых нет в git ---------------------
log "Собираю архив данных 5mb2 (деплой-сайты + обложки/APK + легаси)…"
EXPORT_DIR="$BACKUP_DIR/.export_${TIMESTAMP}"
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
  if tar czf "$DATA_ARCHIVE" -C "$EXPORT_DIR" . 2>>"$BACKUP_DIR/.tar_err_${TIMESTAMP}"; then
    ARCHIVE_SIZE="$(du -h "$DATA_ARCHIVE" 2>/dev/null | cut -f1)"
    log "OK: $DATA_ARCHIVE ($ARCHIVE_SIZE)"
  else
    STATUS_OK=0
    ERRORS+=("tar игровых данных упал: $(tail -3 "$BACKUP_DIR/.tar_err_${TIMESTAMP}" 2>/dev/null | tr '\n' ' ')")
    DATA_ARCHIVE=""
  fi
else
  log "не нашёл ни один из источников данных (DEPLOY_SITES_DIR/GAMES_UPLOADS_VOLUME/LEGACY_SITES_DIR) — архив данных пуст, пропускаю"
  DATA_ARCHIVE=""
fi
rm -rf "$EXPORT_DIR" "$BACKUP_DIR/.tar_err_${TIMESTAMP}"

# --- 3) загрузка в облако ----------------------------------------------------
RCLONE_REMOTE="${RCLONE_REMOTE:-}"
WEBDAV_URL="${WEBDAV_URL:-}"
WEBDAV_USER="${WEBDAV_USER:-}"
WEBDAV_PASSWORD="${WEBDAV_PASSWORD:-}"
UPLOADED=0

upload_file() {
  local f="$1"
  [ -n "$f" ] && [ -f "$f" ] || return 0 # нет файла — нечего грузить, не считаем ошибкой
  if [ -n "$RCLONE_REMOTE" ] && command -v rclone >/dev/null 2>&1; then
    rclone copy "$f" "${RCLONE_REMOTE%/}/" --retries 3
    return $?
  elif [ -n "$WEBDAV_URL" ]; then
    curl -sf -m 300 -u "${WEBDAV_USER}:${WEBDAV_PASSWORD}" -T "$f" "${WEBDAV_URL%/}/$(basename "$f")"
    return $?
  fi
  return 2 # облако не настроено
}

if [ -n "$RCLONE_REMOTE" ] || [ -n "$WEBDAV_URL" ]; then
  ok=1
  [ -f "$DUMP_FILE" ] && { upload_file "$DUMP_FILE" || ok=0; }
  [ -n "$DATA_ARCHIVE" ] && [ -f "$DATA_ARCHIVE" ] && { upload_file "$DATA_ARCHIVE" || ok=0; }
  if [ "$ok" -eq 1 ]; then
    UPLOADED=1
    log "загрузка в облако: OK"
  else
    STATUS_OK=0
    ERRORS+=("загрузка в облако не удалась (rclone/WebDAV) — бэкап остался только локально в $BACKUP_DIR")
  fi
else
  ERRORS+=("облако не настроено (RCLONE_REMOTE/WEBDAV_URL пусты) — бэкап остался только локально в $BACKUP_DIR")
fi

# --- 4) чистим старые локальные бэкапы --------------------------------------
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "db_*.sql.gz" -o -name "games_data_*.tar.gz" \) \
  -mtime "+${LOCAL_RETENTION_DAYS}" -delete 2>/dev/null

# --- 5) отчёт в Telegram ------------------------------------------------------
if [ "$STATUS_OK" -eq 1 ] && [ "$UPLOADED" -eq 1 ]; then
  REPORT="✅ Бэкап NeoBrain успешен (${TIMESTAMP})
БД: $(du -h "$DUMP_FILE" 2>/dev/null | cut -f1)
Данные 5mb2: $([ -n "$DATA_ARCHIVE" ] && du -h "$DATA_ARCHIVE" 2>/dev/null | cut -f1 || echo "нет источников")
Загружено в облако: да"
  echo "$REPORT"
  send_telegram "$REPORT"
  exit 0
else
  REPORT="🚨 Бэкап NeoBrain — ЕСТЬ ПРОБЛЕМЫ (${TIMESTAMP})
$(printf '• %s\n' "${ERRORS[@]}")"
  echo "$REPORT" >&2
  send_telegram "$REPORT"
  exit 1
fi
