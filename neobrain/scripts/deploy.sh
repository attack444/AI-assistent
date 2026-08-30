#!/usr/bin/env bash
# =============================================================================
#  Деплой neobrain в 1 команду — актуальный (2026-08-30).
#  Реальный прод-деплой: /opt/ai-helper/project/deploy/deploy.sh
#      bash /opt/ai-helper/project/deploy/deploy.sh
#
#  Этот файл (neobrain/scripts/deploy.sh) — заглушка-мост: GitHub Actions
#  deploy.yml вызывает именно его путь, поэтому мы просто делегируем на
#  настоящий скрипт, а не выходим с exit 0 как раньше (тот вариант молча
#  «успешно» завершал CI, ничего не деплоя).
# =============================================================================
set -euo pipefail

REAL_DEPLOY="/opt/ai-helper/project/deploy/deploy.sh"
if [[ -x "$REAL_DEPLOY" || -f "$REAL_DEPLOY" ]]; then
  echo "==> Деплой через актуальный скрипт: $REAL_DEPLOY"
  bash "$REAL_DEPLOY"
else
  echo "!!! Не найден $REAL_DEPLOY — прод-деплой невозможен" >&2
  exit 1
fi
