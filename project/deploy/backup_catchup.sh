#!/usr/bin/env bash
# =============================================================================
#  backup_catchup.sh — догоняющий бэкап.
#
#  Проблема: ночной бэкап (backup_neobrain.sh) стоит в crontab на 03:00.
#  Если сервер в этот момент ВЫКЛЮЧЕН (как было 19 и 21 августа 2026), cron
#  молча пропускает запуск — изменения за сутки остаются без копии.
#
#  Решение: этот скрипт вызывает cron чаще (например, каждый час с 04:00 до
#  23:00). Он проверяет, есть ли датированный бэкап ЗА СЕГОДНЯ
#  (db_YYYYMMDD-*.sql.gz). Если нет — запускает полный бэкап немедленно.
#  Так пропущенный ночной запуск «догоняется» после включения сервера.
#
#  Защита от гонок: flock на блокировочном файле — ночной cron и catch-up
#  не могут запуститься одновременно.
#
#  Запуск вручную:  bash backup_catchup.sh
#  Cron: см. install-backup-cron.sh (добавляет строку догона).
# =============================================================================
set -uo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/neobrain}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCK_FILE="/tmp/neobrain-backup.lock"
LOG_FILE="/var/log/ai-helper/backup_neobrain.log"

# Один экземпляр за раз (защита от наложения ночного и догоняющего запусков).
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "[backup_catchup] другой экземпляр бэкапа уже выполняется — пропускаю" >>"$LOG_FILE"
  exit 0
fi

TODAY="$(date '+%Y%m%d')"

# Есть ли датированный бэкап БД за сегодня?
if ls "$BACKUP_DIR"/db_${TODAY}-*.sql.gz >/dev/null 2>&1; then
  echo "[backup_catchup] $TODAY: бэкап уже есть — догон не нужен" >>"$LOG_FILE"
  exit 0
fi

echo "[backup_catchup] $TODAY: ночной бэкап пропущен — запускаю догон $(date '+%H:%M:%S')" >>"$LOG_FILE"
"$SCRIPT_DIR/backup_neobrain.sh" >>"$LOG_FILE" 2>&1
RC=$?
echo "[backup_catchup] догон завершён (rc=$RC) $(date '+%H:%M:%S')" >>"$LOG_FILE"
exit "$RC"
