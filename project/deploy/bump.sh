#!/usr/bin/env bash
# =============================================================================
#  bump.sh — увеличить ?v=N у JS/CSS-файла в index.html.
#
#  ПРОБЛЕМА: патчим JS, но забываем бампить ?v=N → браузеры и CF держат
#  старую версию из кэша. Игроки видят старое поведение, мы гадаем «почему
#  не работает».
#
#  РЕШЕНИЕ: одна команда — находит файл в index.html и увеличивает версию.
#  URL меняется → все кэши (браузер + CF) видят новый файл → грузят с origin.
#
#  Использование:
#    bash /opt/ai-helper/project/deploy/bump.sh wallet-web
#    bash /opt/ai-helper/project/deploy/bump.sh main.js
#    bash /opt/ai-helper/project/deploy/bump.sh --list   # все ?v= в index.html
#
#  Что делает:
#    1. Находит файл в index.html (с ?v=N или без)
#    2. Увеличивает N на 1 (или добавляет ?v=1, если не было)
#    3. Показывает «было → стало»
#    4. НЕ копирует в контейнер (это отдельный sync)
# =============================================================================
set -euo pipefail

INDEX="/opt/ai-helper/neobrain/services/web/src/public/games/ocean-2048/index.html"

if [ "${1:-}" = "--list" ]; then
  echo "=== Текущие версии в index.html ==="
  grep -oE 'js/[a-z-]+\.js\?v=[0-9]+|js/[a-z-]+\.js"' "$INDEX" | sort -u
  exit 0
fi

NAME="${1:-}"
if [ -z "$NAME" ]; then
  echo "Использование: $0 <имя-файла>"
  echo "Пример:        $0 wallet-web"
  echo "Список:        $0 --list"
  exit 1
fi

# Убираем .js если передали с расширением
NAME="${NAME%.js}"

# 1. Файл с ?v=N — увеличиваем N
if grep -qE "js/${NAME}\.js\?v=[0-9]+" "$INDEX"; then
  OLD_LINE=$(grep -oE "js/${NAME}\.js\?v=[0-9]+" "$INDEX" | head -1)
  OLD_VER=$(echo "$OLD_LINE" | grep -oE 'v=[0-9]+' | cut -d= -f2)
  NEW_VER=$((OLD_VER + 1))
  sed -i "s#js/${NAME}\.js?v=${OLD_VER}#js/${NAME}.js?v=${NEW_VER}#g" "$INDEX"
  echo "✓ ${NAME}.js: v=${OLD_VER} → v=${NEW_VER}"
  exit 0
fi

# 2. Файл без ?v= — добавляем ?v=1
if grep -q "js/${NAME}.js\"" "$INDEX"; then
  sed -i "s#js/${NAME}\.js\"#js/${NAME}.js?v=1\"#g" "$INDEX"
  echo "✓ ${NAME}.js: без версии → ?v=1"
  exit 0
fi

# 3. Не найден
echo "✗ Файл js/${NAME}.js не найден в $INDEX" >&2
exit 2
