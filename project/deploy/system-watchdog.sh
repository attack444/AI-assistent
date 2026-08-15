#!/usr/bin/env bash
# Watchdog: 5mb2 + AI Helper + панель/API/DeepSeek.
#   bash project/deploy/system-watchdog.sh
#   bash project/deploy/system-watchdog.sh --ask-deepseek
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

export WATCHDOG_BASE_URL="${WATCHDOG_BASE_URL:-https://127.0.0.1}"
export WATCHDOG_HOST_HEADER="${WATCHDOG_HOST_HEADER:-5mb2.ru}"
export WATCHDOG_API_URL="${WATCHDOG_API_URL:-http://127.0.0.1:8502}"
export WATCHDOG_PANEL_URL="${WATCHDOG_PANEL_URL:-http://127.0.0.1:3000/console}"
export WATCHDOG_ALLOW_RESTART="${WATCHDOG_ALLOW_RESTART:-1}"
export WATCHDOG_ASK_DEEPSEEK="${WATCHDOG_ASK_DEEPSEEK:-1}"
# Ремонт инфраструктуры — DeepSeek, не tiny free model
export LLM_PREFER_FREE=0

ASK=0
for a in "$@"; do
  case "$a" in
    --ask-deepseek|--ask-ai) ASK=1 ;;
  esac
done

# Всегда запускаем проверки локально на хосте: проверки ходят по 127.0.0.1
# (панель/API/сайты) и ремонт требует docker CLI. Внутри контейнера
# (через API /system/watchdog) loopback — это сам контейнер, а docker
# недоступен — проверки давали ложный FAIL.

ARGS=(--remediate --json --base "$WATCHDOG_BASE_URL" --host "$WATCHDOG_HOST_HEADER")
if [[ "$ASK" == "1" ]]; then
  ARGS+=(--ask-deepseek)
fi
cd "$PROJECT_DIR"
python3 "$PROJECT_DIR/system_health.py" "${ARGS[@]}"
