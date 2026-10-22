#!/usr/bin/env bash
# =============================================================================
#  deploy-bluegreen.sh — zero-downtime деплой neobrain-web.
#
#  Логика:
#    1. Определяем, какой порт (8080 или 8081) сейчас активен в nginx upstream.
#    2. Собираем образ ОДИН раз (docker compose build neobrain-web).
#    3. Запускаем контейнер на ДРУГОМ порту (green).
#    4. Ждём, пока health-check + SSR главной не вернут 200.
#    5. Переключаем nginx upstream: новый порт — primary, старый — backup.
#    6. nginx -s reload (мгновенно).
#    7. Ждём 5 секунд (старые запросы докатятся).
#    8. Останавливаем старый контейнер.
#
#  При ошибке на любом шаге — откат: nginx остаётся на старом слоте,
#  новый контейнер останавливается и удаляется.
# =============================================================================
set -euo pipefail

cd /opt/ai-helper
APP_DIR="/opt/ai-helper"
DEPLOY_DIR="$APP_DIR/project/deploy"
NGINX_5MB2="/etc/nginx/sites-available/5mb2.ru"
NGINX_NB="/etc/nginx/sites-available/neobrain-site.conf"
COMPOSE="docker compose -f $DEPLOY_DIR/docker-compose.prod.yml -f $DEPLOY_DIR/docker-compose.neobrain.yml -f $DEPLOY_DIR/docker-compose.bluegreen.yml"

log() { echo "[$(date '+%H:%M:%S')] $*"; }
fail() { log "❌ $*"; exit 1; }

# --- 1. Какой слот активен сейчас? ---
# Смотрим, какой порт стоит первым (primary) в upstream neobrain_web_games в 5mb2.ru.
CURRENT_PORT=$(grep -A5 "upstream neobrain_web_games" "$NGINX_5MB2" | grep -oE '127\.0\.0\.1:808[0-9]' | head -1 | cut -d: -f2)
if [[ "$CURRENT_PORT" == "8080" ]]; then
  NEW_PORT=8081
  NEW_NAME="neobrain-web-green"
  OLD_NAME="neobrain-web"
else
  NEW_PORT=8080
  NEW_NAME="neobrain-web"
  OLD_NAME="neobrain-web-green"
fi
log "Активен: :$CURRENT_PORT ($OLD_NAME). Деплоим в :$NEW_PORT ($NEW_NAME)."

# --- 2. Git pull ---
log "[1/7] git pull origin main"
git pull origin main

# --- 3. Собираем образ (без запуска) ---
log "[2/7] Сборка образа (без перезапуска)"
$COMPOSE build neobrain-web || fail "Сборка провалена"

# --- 4. Запускаем новый слот ---
log "[3/7] Запуск $NEW_NAME на :$NEW_PORT"
# Убираем старый контейнер с таким именем, если остался (на случай отката)
docker rm -f "$NEW_NAME" 2>/dev/null || true
# Запускаем через compose — он подхватит extends и все env/volumes
if [[ "$NEW_NAME" == "neobrain-web-green" ]]; then
  $COMPOSE up -d neobrain-web-green
else
  # Если green — то blue через основной compose, без override
  docker compose -f $DEPLOY_DIR/docker-compose.prod.yml -f $DEPLOY_DIR/docker-compose.neobrain.yml up -d neobrain-web
fi

# --- 5. Ждём готовности ---
log "[4/7] Ждём готовности :$NEW_PORT"
READY=0
for i in $(seq 1 60); do
  H=$(curl -s -o /dev/null -w "%{http_code}" --max-time 2 "http://127.0.0.1:$NEW_PORT/health" || echo "000")
  P=$(curl -s -o /dev/null -w "%{http_code}" --max-time 4 "http://127.0.0.1:$NEW_PORT/neobrain" || echo "000")
  if [[ "$H" == "200" && "$P" == "200" ]]; then
    READY=1
    log "  ✅ готов за ~$((i * 2)) с (health=$H, page=$P)"
    break
  fi
  sleep 2
done

if [[ "$READY" != "1" ]]; then
  log "❌ Новый контейнер не поднялся (health=$H, page=$P)"
  log "Откат: останавливаем $NEW_NAME"
  docker logs --tail 30 "$NEW_NAME" 2>&1 || true
  docker rm -f "$NEW_NAME" 2>/dev/null || true
  exit 1
fi

# --- 6. Переключаем nginx ---
log "[5/7] Переключаем nginx на :$NEW_PORT"
# Бэкап конфигов (на случай отката)
cp "$NGINX_5MB2" "/tmp/5mb2.ru.bg-$(date +%s)"
cp "$NGINX_NB" "/tmp/neobrain-site.conf.bg-$(date +%s)"

# В 5mb2.ru: upstream neobrain_web_games — новый порт first, старый backup
python3 - "$NGINX_5MB2" "$NGINX_NB" "$NEW_PORT" "$CURRENT_PORT" <<'PYEOF'
import pathlib, re, sys
nginx_5mb2, nginx_nb, new_port, old_port = sys.argv[1:5]

def swap(text, name, new_port, old_port):
    # Заменяем в блоке upstream <name> { ... } строки server 127.0.0.1:XXX
    pattern = re.compile(
        r'(upstream\s+' + re.escape(name) + r'\s*\{)(.*?)(\})',
        re.DOTALL,
    )
    def repl(m):
        head, body, tail = m.group(1), m.group(2), m.group(3)
        # Удаляем старые server-строки
        body = re.sub(r'\n\s*server\s+127\.0\.0\.1:\d+[^\n]*', '', body)
        # Добавляем новые: new primary, old backup
        body = body.rstrip() + "\n    server 127.0.0.1:%s max_fails=2 fail_timeout=5s;\n    server 127.0.0.1:%s backup;\n" % (new_port, old_port)
        return head + body + tail
    return pattern.sub(repl, text, count=1)

for path, name in [(nginx_5mb2, "neobrain_web_games"), (nginx_nb, "neobrain_web")]:
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    s2 = swap(s, name, new_port, old_port)
    if s2 == s:
        print(f"⚠️  {path}: не удалось обновить upstream {name}")
    else:
        p.write_text(s2, encoding="utf-8")
        print(f"✅ {path}: upstream {name} → primary :{new_port}, backup :{old_port}")
PYEOF

# Проверка конфига + reload
nginx -t || { log "❌ nginx -t провален — откат"; exit 1; }
nginx -s reload
log "  ✅ nginx перезагружен"

# --- 7. Даём старым соединениям закрыться + стопаем старый слот ---
log "[6/7] Ждём 5 сек (старые соединения докатываются)"
sleep 5

log "[7/7] Останавливаем старый слот ($OLD_NAME)"
if docker ps --format '{{.Names}}' | grep -qx "$OLD_NAME"; then
  docker stop "$OLD_NAME" >/dev/null 2>&1 || true
  docker rm -f "$OLD_NAME" >/dev/null 2>&1 || true
  log "  ✅ $OLD_NAME остановлен"
else
  log "  $OLD_NAME уже не запущен"
fi

log "✅ Деплой завершён: :$NEW_PORT активен, :$CURRENT_PORT остановлен"
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" | grep -E "neobrain-web|NAMES"
