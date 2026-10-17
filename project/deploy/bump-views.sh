#!/usr/bin/env bash
# =============================================================================
#  bump-views.sh — поднять ?v=N у CSS/JS во всех EJS-шаблонах.
#
#  Зачем: с STATIC_CACHE=prod файлы с ?v=N кешируются на год. Поправили CSS/JS
#  и не подняли версию → пользователи год видят старый файл.
#
#  Использование:
#    bash bump-views.sh css/style.css
#    bash bump-views.sh js/common.js
#    bash bump-views.sh --list
# =============================================================================
set -euo pipefail
ROOT=/opt/ai-helper/neobrain/services/web/src/views

if [ "${1:-}" = "--list" ]; then
  grep -rhoE '/static/[a-z]+/(css|js)/[a-z0-9.-]+\.(css|js)\?v=[0-9]+' "$ROOT" | sort -u
  exit 0
fi

NAME="${1:?укажите файл, например css/style.css}"
found=0
while IFS= read -r f; do
  cur=$(grep -oE "${NAME}\?v=[0-9]+" "$f" | head -1 | grep -oE '[0-9]+$')
  next=$((cur + 1))
  sed -i "s|${NAME}?v=${cur}|${NAME}?v=${next}|g" "$f"
  echo "${f#$ROOT/}: v$cur -> v$next"
  found=$((found + 1))
done < <(grep -rl "${NAME}?v=" "$ROOT" || true)

if [ "$found" -eq 0 ]; then
  echo "Не найдено '${NAME}?v=' в шаблонах — добавьте ?v=1 вручную."
  exit 1
fi

