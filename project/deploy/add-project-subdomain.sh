#!/usr/bin/env bash
# =============================================================================
#  add-project-subdomain.sh — поддомен под опубликованный проект NeoBrain.
#
#  Зачем: «песочница» у каждого проекта УЖЕ есть — это изолированный контейнер
#  site-<projectId>, доступный по /p/<projectId>/ (см. services/web/deployProxy.js).
#  Этот скрипт повторяет паттерн utro.neobrain.site: даёт проекту собственный
#  красивый поддомен <name>.neobrain.site, проксируя на /p/<projectId>/.
#
#  Использование:
#    sudo bash add-project-subdomain.sh <поддомен> <projectId>
#    Пример: sudo bash add-project-subdomain.sh demo-alfa 4df5b090-eced-468e-9c11-6c4bc8e37e84
#
#  После запуска:
#    1) Добавьте A-запись  <поддомен>.neobrain.site  →  77.91.94.29
#       (в DNS-панели домена; wildcard-записи у neobrain.site НЕТ)
#    2) Выпустите SSL:  sudo certbot --nginx -d <поддомен>.neobrain.site
#    3) Готово — https://<поддомен>.neobrain.site откроет сайт проекта.
#
#  Важно: код НЕ выкладывается «в тест» — контейнер уже изолирован. Поддомен
#  лишь добавляет удобный адрес для показа превью/демо, ничего не дублируя.
# =============================================================================
set -euo pipefail

DOMAIN_ROOT="neobrain.site"
PROXY_BASE="http://127.0.0.1:8080"
SITES_AVAILABLE="/etc/nginx/sites-available"
SITES_ENABLED="/etc/nginx/sites-enabled"

if [[ $# -ne 2 ]]; then
  echo "Ошибка: нужно два аргумента." >&2
  echo "  sudo bash $0 <поддомен> <projectId>" >&2
  echo "  Пример: sudo bash $0 demo-alfa 4df5b090-eced-468e-9c11-6c4bc8e37e84" >&2
  exit 1
fi

SUBDOMAIN="$1"
PROJECT_ID="$2"

# Поддомен: только латиница/цифры/дефис, без лишних точек.
if [[ ! "$SUBDOMAIN" =~ ^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$ ]]; then
  echo "Ошибка: поддомен «$SUBDOMAIN» невалиден (только a-z0-9 и дефис)." >&2
  exit 1
fi

# projectId — UUID (как в Prisma @default(uuid())), без ".." и слэшей.
if [[ ! "$PROJECT_ID" =~ ^[a-zA-Z0-9_-]{1,64}$ ]]; then
  echo "Ошибка: projectId «$PROJECT_ID» невалиден." >&2
  exit 1
fi

HOST="$SUBDOMAIN.$DOMAIN_ROOT"
CONF="$SITES_AVAILABLE/$SUBDOMAIN-$DOMAIN_ROOT.conf"
LINK="$SITES_ENABLED/$SUBDOMAIN-$DOMAIN_ROOT.conf"

# Проверка: контейнер site-<projectId> существует (публикация состоялась)?
if ! docker ps --format '{{.Names}}' | grep -qx "site-$PROJECT_ID"; then
  echo "Предупреждение: контейнер site-$PROJECT_ID не найден. Проверьте, что" >&2
  echo "проект действительно опубликован (DEPLOY_SANDBOX_MODE=container)." >&2
  echo "Продолжаю — поддомен создастся, но покажет 502 до запуска контейнера." >&2
fi

if [[ -f "$CONF" ]]; then
  echo "Ошибка: конфиг $CONF уже существует." >&2
  exit 1
fi

# Шаблон повторяет utro-neobrain-site.conf. После certbot добавится
# 443-блок и редирект с HTTP (комментарии «managed by Certbot»).
cat > "$CONF" <<EOF
# NeoBrain SaaS → поддомен $HOST (превью проекта $PROJECT_ID).
# Проксируем на neobrain-web (:8080), который сам проксирует /p/$PROJECT_ID/
# на изолированный site-контейнер. Относительные пути резолвятся через
# proxy_pass с URI-префиксом /p/$PROJECT_ID/.

server {
    server_name $HOST;

    location / {
        proxy_pass         $PROXY_BASE/p/$PROJECT_ID/;
        proxy_http_version 1.1;
        proxy_set_header   Host              \$host;
        proxy_set_header   X-Real-IP         \$remote_addr;
        proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }

    listen 80;
    listen [::]:80;
}
EOF

ln -s "$CONF" "$LINK"

# Проверка конфигурации перед перезапуском.
if ! nginx -t; then
  echo "Ошибка: nginx -t не прошёл. Конфиг: $CONF" >&2
  rm -f "$LINK" "$CONF"
  exit 1
fi

systemctl reload nginx

echo "✅ Поддомен создан: http://$HOST  →  $PROXY_BASE/p/$PROJECT_ID/"
echo ""
echo "Дальше (2 шага):"
echo "  1) В DNS-панели добавьте A-запись:  $HOST  →  77.91.94.29"
echo "  2) Выпустите SSL:  sudo certbot --nginx -d $HOST"
echo ""
echo "Готово — https://$HOST откроет сайт проекта $PROJECT_ID."
