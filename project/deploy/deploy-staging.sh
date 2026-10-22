#!/usr/bin/env bash
# Деплой staging: загружает .env и делает stack deploy.
set -euo pipefail
cd /opt/ai-helper/project/deploy

# Безопасная загрузка .env
eval "$(python3 - <<'PY'
import pathlib, shlex
env_path = pathlib.Path("/opt/ai-helper/project/.env")
lines = []
for line in env_path.read_text(encoding="utf-8").splitlines():
    s = line.strip()
    if not s or s.startswith("#") or "=" not in s:
        continue
    key, _, value = s.partition("=")
    key = key.strip()
    if value.startswith('"') and value.endswith('"'):
        value = value[1:-1]
    elif value.startswith("'") and value.endswith("'"):
        value = value[1:-1]
    lines.append(f"export {key}={shlex.quote(value)}")
print("\n".join(lines))
PY
)"

# Явно резолвим SESSION_SECRET — docker stack deploy не умеет вложенные ${A:-${B}}
export SESSION_SECRET="${NEOBRAIN_SESSION_SECRET:-${SECRET_KEY}}"
if [ -z "${SESSION_SECRET:-}" ]; then
  echo "❌ SESSION_SECRET пустой — проверь .env (SECRET_KEY)"
  exit 1
fi
echo "  SESSION_SECRET: ${SESSION_SECRET:0:15}..."

echo "  SECRET_KEY: ${SECRET_KEY:0:15}..."

# Удаляем старый стек (если был) и деплоим заново
docker stack rm neobrain-staging 2>/dev/null || true
sleep 3
docker stack deploy -c docker-stack-staging.yml neobrain-staging

echo ""
echo "=== Ждём 20 сек ==="
sleep 20
docker stack services neobrain-staging
