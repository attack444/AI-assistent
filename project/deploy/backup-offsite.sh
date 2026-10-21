#!/bin/bash
set -euo pipefail

BACKUP_DIR="/var/backups/neobrain"
R2_REMOTE="r2:neobrain-backups"
DATE=$(date +%Y%m%d-%H%M%S)
LOG="/var/log/ai-helper/backup-offsite.log"

mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

log "=== Старт offsite-бэкапа в R2 ==="

# 1. Дамп БД
DB_DUMP="$BACKUP_DIR/db_${DATE}.sql.gz"
if [ ! -f "$DB_DUMP" ]; then
    log "Дамп БД..."
    docker exec ai-helper-db pg_dump -U aihelper -d neobrain | gzip > "$DB_DUMP"
    log "OK: $DB_DUMP ($(du -h "$DB_DUMP" | cut -f1))"
fi

# 2. Архив с файлами сайтов
FILES_ARCHIVE="$BACKUP_DIR/files_${DATE}.tar.gz"
if [ ! -f "$FILES_ARCHIVE" ]; then
    log "Архив файлов (deployed-sites)..."
    tar -czf "$FILES_ARCHIVE" -C /opt/neobrain deployed-sites 2>/dev/null || true
    log "OK: $FILES_ARCHIVE ($(du -h "$FILES_ARCHIVE" | cut -f1))"
fi

# 3. Отправка в R2
log "Отправка в $R2_REMOTE ..."
rclone copy "$DB_DUMP" "$R2_REMOTE/db/"
rclone copy "$FILES_ARCHIVE" "$R2_REMOTE/files/"
log "OK: оба архива загружены в R2"

# 4. Чистка старых бэкапов (оставляем 7 дней)
log "Чистка старых бэкапов (локально и в R2)..."
find "$BACKUP_DIR" -name "db_*.sql.gz" -mtime +7 -delete
find "$BACKUP_DIR" -name "files_*.tar.gz" -mtime +7 -delete
rclone delete "$R2_REMOTE/db/" --min-age 7d
rclone delete "$R2_REMOTE/files/" --min-age 7d
log "OK: старые бэкапы удалены"
log "=== Offsite-бэкап завершён ==="
