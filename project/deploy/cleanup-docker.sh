#!/bin/bash
# Чистит Docker-мусор: build cache, старые образы, dangling volumes.
# Запускается раз в неделю (воскресенье 4:00). Не трогает активные контейнеры.
set -e
LOG=/var/log/ai-helper/cleanup-docker.log
mkdir -p "$(dirname "$LOG")"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

log "=== Старт очистки Docker ==="

# 1. Build cache (освобождает больше всего)
CACHE=$(docker system df --format '{{.BuildCache}}' | tail -1 || echo "0B")
log "Build cache до: $CACHE"
docker builder prune -f --filter "until=72h" 2>&1 | tail -1 | tee -a "$LOG"

# 2. Остановленные контейнеры
log "Остановленные контейнеры:"
docker container prune -f 2>&1 | tail -1 | tee -a "$LOG"

# 3. Dangling volumes (только неиспользуемые)
log "Неиспользуемые volumes:"
docker volume prune -f 2>&1 | tail -1 | tee -a "$LOG"

# 4a. Старые образы (старше 7 дней) — освобождает больше
log "Старые образы (>7 дней):"
docker image prune -a -f --filter "until=168h" 2>&1 | tail -1 | tee -a "$LOG"

# 4b. Dangling images (untagged)
log "Dangling images:"
docker image prune -f 2>&1 | tail -1 | tee -a "$LOG"

# 5. Итог
log "Место на диске после:"
df -h / | tail -1 | tee -a "$LOG"
log "=== Очистка завершена ==="
