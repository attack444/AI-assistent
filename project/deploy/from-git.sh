#!/usr/bin/env bash
# Деплой текущего main из Git на сервер.
# Запускать на сервере: bash project/deploy/from-git.sh
# Локально правим и пушим; сервер только подтягивает и собирает.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/ai-helper}"
cd "$APP_DIR"

echo "[deploy] git pull"
git pull --ff-only origin main

echo "[deploy] build web"
docker build -t deploy-neobrain-web:latest -f neobrain/services/web/Dockerfile neobrain

echo "[deploy] build worker"
docker build -t deploy-neobrain-worker:latest -f neobrain/services/worker/Dockerfile neobrain

echo "[deploy] stack"
bash "$APP_DIR/project/deploy/redeploy-neobrain.sh"
