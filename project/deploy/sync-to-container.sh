#!/usr/bin/env bash
# =============================================================================
#  sync-to-container.sh — синхронизирует изменённые файлы из src/ в контейнер.
#
#  ПРОБЛЕМА: при разработке мы правим файлы через python/sed, а потом
#  ЗАБЫВАЕМ сделать docker cp. Патч живёт в файле на хосте, но не в контейнере.
#  Игроки видят старую версию, мы гадаем «почему не работает».
#
#  РЕШЕНИЕ: одна команда — синхронизирует ВСЁ, что могло измениться, и
#  проверяет синтаксис всех JS. Не надо думать «а скопировал ли я файл».
#
#  Использование:
#    bash /opt/ai-helper/project/deploy/sync-to-container.sh
#    bash /opt/ai-helper/project/deploy/sync-to-container.sh --no-restart
#
#  Что синхронизируется:
#    - src/controllers/*.js
#    - src/routes/*.js
#    - src/views/**/*.ejs
#    - src/public/**/*.js
#    - src/config.js, src/app.js
#
#  Что НЕ синхронизируется (только через --build):
#    - prisma/schema.prisma, migrations/ (требуют migrate deploy)
#    - Dockerfile, package.json, node_modules
# =============================================================================
set -euo pipefail

CONTAINER="neobrain-web"
SRC_DIR="/opt/ai-helper/neobrain/services/web/src"
CONT_DST="/app/src"
RESTART="${1:-}"

log() { echo "[$(date '+%H:%M:%S')] $*"; }
fail() { echo "ОШИБКА: $*" >&2; exit 1; }

# --- 1. Проверка контейнера ----------------------------------------------
if ! docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | grep -q true; then
  fail "контейнер $CONTAINER не запущен"
fi

# --- 2. Список изменённых файлов (по mtime за последние 24 часа) ---------
# Лучше, чем rsync всего src/ — быстрее, и точно не зацепит .bak
log "Собираю список файлов, изменённых за последние 24 часа…"

CHANGED="$(find "$SRC_DIR" -type f \
  \( -name '*.js' -o -name '*.ejs' -o -name '*.html' -o -name '*.css' \) \
  -mmin -1440 2>/dev/null \
  | grep -vE '\.bak|node_modules' || true)"

COUNT=$(echo "$CHANGED" | grep -c . || echo 0)
if [ "$COUNT" -eq 0 ]; then
  log "Нет изменённых файлов за 24 часа. Возможно, нечего синхронизировать."
  exit 0
fi

log "Найдено файлов: $COUNT"

# --- 3. Проверка синтаксиса JS локально ----------------------------------
log "Проверяю синтаксис JS…"
JS_ERRORS=0
while IFS= read -r f; do
  [ -z "$f" ] && continue
  if [[ "$f" == *.js ]]; then
    if ! node --check "$f" >/dev/null 2>&1; then
      echo "  ✗ SYNTAX ERROR: $f" >&2
      node --check "$f" 2>&1 | head -3 >&2
      JS_ERRORS=$((JS_ERRORS + 1))
    fi
  fi
done <<< "$CHANGED"

if [ "$JS_ERRORS" -gt 0 ]; then
  fail "найдено $JS_ERRORS ошибок синтаксиса — НЕ копирую в контейнер"
fi
log "Синтаксис ок."

# --- 4. Копирование ------------------------------------------------------
log "Копирую файлы в $CONTAINER:$CONT_DST …"
COPIED=0
while IFS= read -r f; do
  [ -z "$f" ] && continue
  REL="${f#$SRC_DIR/}"
  DST="$CONT_DST/$REL"
  # Убедимся, что директория существует в контейнере
  DST_DIR="$(dirname "$DST")"
  docker exec "$CONTAINER" mkdir -p "$DST_DIR" >/dev/null 2>&1 || true
  docker cp "$f" "$CONTAINER:$DST" >/dev/null
  COPIED=$((COPIED + 1))
done <<< "$CHANGED"
log "Скопировано: $COPIED"

# --- 5. Рестарт (опционально) -------------------------------------------
if [ "$RESTART" != "--no-restart" ]; then
  log "Перезапускаю $CONTAINER …"
  docker restart "$CONTAINER" >/dev/null
  sleep 6
  if curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8080/health 2>/dev/null | grep -q 200; then
    log "OK: контейнер живой"
  else
    fail "контейнер не отвечает после рестарта"
  fi
else
  log "Рестарт пропущен (--no-restart). Не забудь: docker restart $CONTAINER"
fi

log "=== Готово ==="
