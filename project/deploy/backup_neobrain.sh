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
#    3) Секреты и конфиг: архивирует .env (ENV_FILES) — БЕЗ НИХ НЕ ВОССТАНОВИТЬ
#       конфигурацию (пароли Robokassa/SMTP/БД). Архив с правами 0600.
#    4) ДАТИРОВАННЫЕ копии: каждый запуск создаёт НОВЫЙ файл
#       db_YYYYMMDD-HHMMSS.sql.gz + games_data_YYYYMMDD-HHMMSS.tar.gz +
#       env_YYYYMMDD-HHMMSS.tar.gz. Хранятся последние RETENTION_DAYS
#       (по умолчанию 7) дней, более старые удаляются автоматически (ротация).
#       Для обратной совместимости обновляются симлинки *_latest.* на свежие.
#       Запись атомарная (через .tmp + mv).
#    5) OFFSITE-копия (опционально): после локального бэкапа содержимое
#       BACKUP_DIR зеркалится во внешнее хранилище (защита от отказа диска
#       или всего VPS). Поддерживается один из трёх транспортов — задаётся
#       env-переменными, приоритет: OFFSITE_SSH_TARGET > RCLONE_REMOTE > WEBDAV_URL:
#         OFFSITE_SSH_TARGET  — rsync через SSH, напр. user@backup-host:/backups/neobrain
#                               (папка на удалённой стороне должна существовать;
#                               ключ — в /root/.ssh; --delete зеркалит ротацию)
#         RCLONE_REMOTE       — rclone, напр. yandex:/backups/neobrain (нужен rclone)
#         WEBDAV_URL/USER/PASSWORD — прямой WebDAV без rclone (через curl)
#       Если ни одна переменная не задана — offsite пропускается. Ошибка offsite
#       НЕ роняет основной бэкап, но попадает в итоговый список ERRORS.
#
#  Запуск вручную:  bash backup_neobrain.sh
#  Cron (03:00 каждую ночь) — см. install-backup-cron.sh.
# =============================================================================
set -uo pipefail # без -e: одна неудавшаяся команда не должна прерывать логику

BACKUP_DIR="${BACKUP_DIR:-/var/backups/neobrain}"
# LOCAL_RETENTION_DAYS — псевдоним для совместимости с документацией в .env.
RETENTION_DAYS="${RETENTION_DAYS:-${LOCAL_RETENTION_DAYS:-7}}"
mkdir -p "$BACKUP_DIR"

DB_CONTAINER="${DB_CONTAINER:-ai-helper-db}"
DB_SUPERUSER="${DB_SUPERUSER:-${POSTGRES_USER:-aihelper}}"

DEPLOY_SITES_DIR="${DEPLOY_SITES_DIR:-/opt/neobrain/deployed-sites}"
GAMES_UPLOADS_VOLUME="${GAMES_UPLOADS_VOLUME:-neobrain_uploads}"
LEGACY_SITES_DIR="${LEGACY_SITES_DIR:-/var/ai-helper/sites/5mb2}"
# Пробелоразделяемый список .env-файлов (секреты) для архивации:
ENV_FILES="${ENV_FILES:-/opt/ai-helper/project/.env /opt/ai-helper/neobrain/.env}"

# --- Offsite-копия (опционально). Если все три пустые — шаг пропускается. ---
OFFSITE_SSH_TARGET="${OFFSITE_SSH_TARGET:-}"   # rsync через SSH: user@host:/path
RCLONE_REMOTE="${RCLONE_REMOTE:-}"             # rclone: remote:path (yandex:/backups/neobrain)
WEBDAV_URL="${WEBDAV_URL:-}"                   # прямой WebDAV без rclone
WEBDAV_USER="${WEBDAV_USER:-}"
WEBDAV_PASSWORD="${WEBDAV_PASSWORD:-}"

TS="$(date '+%Y%m%d-%H%M%S')"
DUMP_FILE="$BACKUP_DIR/db_${TS}.sql.gz"
DATA_ARCHIVE="$BACKUP_DIR/games_data_${TS}.tar.gz"
ENV_ARCHIVE="$BACKUP_DIR/env_${TS}.tar.gz"

STATUS_OK=1
ERRORS=()
log() { echo "[$(date '+%H:%M:%S')] $*"; }

# --- 0) ротация: удаляем датированные бэкапы старше RETENTION_DAYS дней ------
find "$BACKUP_DIR" -maxdepth 1 -type f \
  \( -name "db_20[0-9][0-9]*.sql.gz" -o -name "games_data_20[0-9][0-9]*.tar.gz" \
     -o -name "env_20[0-9][0-9]*.tar.gz" \) \
  -mtime +"$RETENTION_DAYS" -delete 2>/dev/null

# --- 1) pg_dumpall (все базы + роли одним файлом) ---------------------------
log "pg_dumpall из контейнера $DB_CONTAINER (пользователь $DB_SUPERUSER)…"
PG_ERR="$BACKUP_DIR/.pgdump_err"
if command -v docker >/dev/null 2>&1 && docker exec "$DB_CONTAINER" \
    pg_dumpall -U "$DB_SUPERUSER" 2>"$PG_ERR" | gzip >"$DUMP_FILE.tmp"; then
  mv -f "$DUMP_FILE.tmp" "$DUMP_FILE"
  chmod 600 "$DUMP_FILE"   # дамп БД содержит данные пользователей — только root
  ln -sf "$(basename "$DUMP_FILE")" "$BACKUP_DIR/db_latest.sql.gz"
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
    chmod 600 "$DATA_ARCHIVE"  # данные клиентов/обложки/APK — только root (как db/env)
    ln -sf "$(basename "$DATA_ARCHIVE")" "$BACKUP_DIR/games_data_latest.tar.gz"
    ARCHIVE_SIZE="$(du -h "$DATA_ARCHIVE" 2>/dev/null | cut -f1)"
    log "OK: $DATA_ARCHIVE ($ARCHIVE_SIZE, права 600)"
  else
    STATUS_OK=0
    ERRORS+=("tar игровых данных упал: $(tail -3 "$BACKUP_DIR/.tar_err" 2>/dev/null | tr '\n' ' ')")
    rm -f "$DATA_ARCHIVE.tmp"
  fi
else
  log "не нашёл ни один из источников данных (DEPLOY_SITES_DIR/GAMES_UPLOADS_VOLUME/LEGACY_SITES_DIR) — архив данных пропущен"
fi
rm -rf "$EXPORT_DIR" "$BACKUP_DIR/.tar_err"

# --- 2.5) секреты и конфиг (.env) — критично для восстановления -------------
log "Архивирую секреты (.env)…"
EXPORT_ENV_DIR="$BACKUP_DIR/.export-env"
rm -rf "$EXPORT_ENV_DIR"
mkdir -p "$EXPORT_ENV_DIR"
ENV_OK=0
for f in $ENV_FILES; do
  if [ -f "$f" ]; then
    if cp -a --parents "$f" "$EXPORT_ENV_DIR/" 2>>"$BACKUP_DIR/.tar_err"; then
      ENV_OK=1
    fi
  else
    log "предупреждение: $f не найден (пропущен)"
  fi
done
if [ "$ENV_OK" -eq 1 ]; then
  if tar czf "$ENV_ARCHIVE.tmp" -C "$EXPORT_ENV_DIR" . 2>>"$BACKUP_DIR/.tar_err"; then
    mv -f "$ENV_ARCHIVE.tmp" "$ENV_ARCHIVE"
    chmod 600 "$ENV_ARCHIVE"
    ln -sf "$(basename "$ENV_ARCHIVE")" "$BACKUP_DIR/env_latest.tar.gz"
    log "OK: $ENV_ARCHIVE (секреты, права 600)"
  else
    STATUS_OK=0
    ERRORS+=("tar .env упал: $(tail -3 "$BACKUP_DIR/.tar_err" 2>/dev/null | tr '\n' ' ')")
    rm -f "$ENV_ARCHIVE.tmp"
  fi
else
  log "не найден ни один .env из ENV_FILES — секреты пропущены"
fi
rm -rf "$EXPORT_ENV_DIR" "$BACKUP_DIR/.tar_err"

# --- 2.8) offsite-копия (rsync / rclone / WebDAV) — опционально -------------
# Зеркалит BACKUP_DIR во внешнее хранилище. Если задано несколько транспортов,
# приоритет: OFFSITE_SSH_TARGET > RCLONE_REMOTE > WEBDAV_URL. Ошибка offsite
# не роняет основной бэкап, но попадает в итоговый список ERRORS.
OFFSITE_ERR="$BACKUP_DIR/.offsite_err"
if [ -n "$OFFSITE_SSH_TARGET" ]; then
  log "Offsite: rsync → $OFFSITE_SSH_TARGET …"
  if command -v rsync >/dev/null 2>&1; then
    if rsync -a --delete --timeout=120 -e ssh "$BACKUP_DIR/" "$OFFSITE_SSH_TARGET/" \
        2>"$OFFSITE_ERR"; then
      log "OK: offsite rsync завершён"
    else
      STATUS_OK=0
      ERRORS+=("offsite rsync упал: $(tail -3 "$OFFSITE_ERR" 2>/dev/null | tr '\n' ' ')")
    fi
  else
    STATUS_OK=0
    ERRORS+=("OFFSITE_SSH_TARGET задан, но rsync не установлен")
  fi
elif [ -n "$RCLONE_REMOTE" ]; then
  log "Offsite: rclone → $RCLONE_REMOTE …"
  if command -v rclone >/dev/null 2>&1; then
    if rclone copy "$BACKUP_DIR/" "$RCLONE_REMOTE" --transfers 4 --retries 3 \
        2>"$OFFSITE_ERR"; then
      log "OK: offsite rclone завершён"
    else
      STATUS_OK=0
      ERRORS+=("offsite rclone упал: $(tail -3 "$OFFSITE_ERR" 2>/dev/null | tr '\n' ' ')")
    fi
  else
    STATUS_OK=0
    ERRORS+=("RCLONE_REMOTE задан, но rclone не установлен — поставь: curl https://rclone.org/install.sh | bash")
  fi
elif [ -n "$WEBDAV_URL" ]; then
  log "Offsite: WebDAV → $WEBDAV_URL …"
  if command -v curl >/dev/null 2>&1; then
    W_OK=1
    # Отправляем ТОЛЬКО свежие датированные файлы этого запуска (симлинки
    # *_latest дублируют их; ротацию на удалённой стороне даёт rsync --delete).
    for f in "$DUMP_FILE" "$DATA_ARCHIVE" "$ENV_ARCHIVE"; do
      [ -f "$f" ] || continue
      name="$(basename "$f")"
      if ! curl -fsS --connect-timeout 30 --max-time 600 \
           -u "$WEBDAV_USER:$WEBDAV_PASSWORD" \
           -T "$f" "${WEBDAV_URL%/}/$name" 2>"$OFFSITE_ERR"; then
        W_OK=0
        ERRORS+=("offsite WebDAV $name упал: $(tail -2 "$OFFSITE_ERR" 2>/dev/null | tr '\n' ' ')")
      fi
    done
    if [ "$W_OK" -eq 1 ]; then
      log "OK: offsite WebDAV завершён"
    else
      STATUS_OK=0
    fi
  else
    STATUS_OK=0
    ERRORS+=("WEBDAV_URL задан, но curl не установлен")
  fi
fi
rm -f "$OFFSITE_ERR"

# --- 3) итог ----------------------------------------------------------------
if [ "$STATUS_OK" -eq 1 ]; then
  echo "Бэкап NeoBrain успешен: $DUMP_FILE + $DATA_ARCHIVE + $ENV_ARCHIVE"
  exit 0
else
  echo "Бэкап NeoBrain — ЕСТЬ ПРОБЛЕМЫ:" >&2
  printf '• %s\n' "${ERRORS[@]}" >&2
  exit 1
fi
