#!/bin/bash
# Обработка доменов: читаем .meta.json из .nginx-configs/, применяем Nginx-конфиги,
# выпускаем SSL через certbot --webroot. Запускается cron'ом каждую минуту.
set -euo pipefail

JOBS_DIR="/opt/neobrain/deployed-sites/.nginx-configs"
NGINX_AVAILABLE="/etc/nginx/sites-available"
NGINX_ENABLED="/etc/nginx/sites-enabled"
WEBROOT="/var/www/letsencrypt"
LOG="/var/log/ai-helper/domains.log"
mkdir -p "$(dirname "$LOG")" "$JOBS_DIR" "$WEBROOT"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

[ ! -d "$JOBS_DIR" ] && exit 0

# --- обработка всех pending-джобов -----------------------------------------
shopt -s nullglob
for meta in "$JOBS_DIR"/*.meta.json; do
  slug=$(basename "$meta" .meta.json)
  status=$(python3 -c "import json,sys;print(json.load(open('$meta')).get('status',''))" 2>/dev/null || echo "")
  
  # Обрабатываем только pending
  [ "$status" != "pending" ] && continue

  # (disabled обрабатываем отдельно ниже — до pending, чтобы не мешал)
  if [ "$status" = "disabled" ]; then
    host=$(python3 -c "import json;print(json.load(open('$meta'))['host'])" 2>/dev/null || echo "")
    # Удаляем симлинк из sites-enabled → nginx перестаёт отдавать домен
    if [ -L "$NGINX_ENABLED/$slug.conf" ]; then
      rm -f "$NGINX_ENABLED/$slug.conf"
      log "🔕 $slug: disabled → симлинк удалён"
    fi
    # Ставим suspended, чтобы не обрабатывать повторно (пока не будет publish)
    python3 -c "import json;d=json.load(open('$meta'));d['status']='suspended';d['error']=None;json.dump(d,open('$meta','w'),indent=2)"
    systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true
    continue
  fi
  
  host=$(python3 -c "import json;print(json.load(open('$meta'))['host'])")
  pid=$(python3 -c "import json;print(json.load(open('$meta'))['projectId'])")
  type=$(python3 -c "import json;print(json.load(open('$meta')).get('type','subdomain'))")
  project_type=$(python3 -c "import json;print(json.load(open('$meta')).get('projectType','static'))")
  email=$(python3 -c "import json;print(json.load(open('$meta')).get('email','admin@neobrain.site'))")
  
  log "→ $slug ($host, type=$type, project=$pid)"
  
  conf_source="$JOBS_DIR/$slug.conf"
  if [ ! -f "$conf_source" ]; then
    log "  ❌ нет $conf_source"
    python3 -c "import json;d=json.load(open('$meta'));d['status']='error';d['error']='no_conf_file';json.dump(d,open('$meta','w'),indent=2)"
    continue
  fi
  
  # --- 1. Применяем HTTP-конфиг (для certbot webroot) --------------------
  if [ ! -L "$NGINX_ENABLED/$slug.conf" ]; then
    cp "$conf_source" "$NGINX_AVAILABLE/$slug.conf"
    ln -sf "$NGINX_AVAILABLE/$slug.conf" "$NGINX_ENABLED/$slug.conf"
    log "  ✅ HTTP conf применён"
  fi
  
  if ! nginx -t 2>/dev/null; then
    log "  ❌ nginx -t failed, откатываем"
    rm -f "$NGINX_ENABLED/$slug.conf"
    nginx -t 2>/dev/null || true
    python3 -c "import json;d=json.load(open('$meta'));d['status']='error';d['error']='nginx_t';json.dump(d,open('$meta','w'),indent=2)"
    continue
  fi
  systemctl reload nginx 2>/dev/null || true
  
  # --- 2. Проверка DNS (для custom-доменов) ----------------------------
  if [ "$type" = "custom" ]; then
    resolved=$(dig +short "$host" A 2>/dev/null | head -1)
    if [ -z "$resolved" ]; then
      log "  ⚠️ DNS не настроен для $host (нет A-записи). Ждём."
      # Не считаем ошибкой — ждём следующего запуска cron
      continue
    fi
    if [ "$resolved" != "77.91.94.29" ]; then
      log "  ⚠️ $host → $resolved (ожидался 77.91.94.29). Ждём."
      continue
    fi
    log "  ✅ DNS: $host → $resolved"
  fi
  
  # --- 2.5. Принудительный перевыпуск (запрошен из кабинета) -----------
  action=$(python3 -c "import json;print(json.load(open('$meta')).get('action',''))" 2>/dev/null || echo "")
  if [ "$action" = "reissue_ssl" ]; then
    log "  → принудительный перевыпуск SSL для $host"
    if certbot renew --cert-name "$host" --force-renewal --quiet 2>>"$LOG"; then
      log "  ✅ SSL перевыпущен"
      python3 -c "import json;d=json.load(open('$meta'));d['action']=None;d['status']='pending';d['error']=None;json.dump(d,open('$meta','w'),indent=2)"
    else
      log "  ❌ перевыпуск SSL не удался"
      python3 -c "import json;d=json.load(open('$meta'));d['status']='error';d['error']='certbot_renew';d['action']=None;json.dump(d,open('$meta','w'),indent=2)"
      continue
    fi
  fi

  # --- 3. Выпуск SSL через certbot --webroot --------------------------
  if [ -f "/etc/letsencrypt/live/$host/fullchain.pem" ]; then
    log "  ✅ SSL уже есть для $host"
  else
    log "  → certbot --webroot для $host"
    if certbot certonly --webroot -w "$WEBROOT" -d "$host" \
        --server https://acme-v02.api.letsencrypt.org/directory \
        --account a77544e981759154a87bf367a84767db \
        --email "$email" --agree-tos --non-interactive \
        --quiet 2>>"$LOG"; then
      log "  ✅ SSL выпущен"
    else
      log "  ❌ certbot failed (см. лог выше)"
      python3 -c "import json;d=json.load(open('$meta'));d['status']='error';d['error']='certbot';json.dump(d,open('$meta','w'),indent=2)"
      continue
    fi
  fi
  
  # --- 4. Заменяем HTTP-конфиг на SSL ----------------------------------
  # Просим web сгенерировать SSL-конфиг (или вручную — здесь inline шаблон).
  ssl_conf=$(cat <<EOF
# Auto-generated SSL for $host (project $pid).
server {
    listen 80;
    listen [::]:80;
    server_name $host;
    location /.well-known/acme-challenge/ { root $WEBROOT; }
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name $host;
    ssl_certificate /etc/letsencrypt/live/$host/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$host/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
    client_max_body_size 16M;
    access_log /var/log/nginx/clients.log client_visits;
    location / {
# --- NEOBRAIN_STATIC_OR_DYNAMIC ---
    }
}
EOF
)
  # Развилка: static → alias на папку, dynamic → proxy_pass на web /p/<pid>/
  # (web в neobrain_sandbox-сети, видит app-<pid>:3000; nginx на хосте — нет).
  if [ "$project_type" = "dynamic" ]; then
    location_block="        proxy_pass http://127.0.0.1:8080/p/$pid/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Connection \"\";
        proxy_read_timeout 300s;
        add_header Strict-Transport-Security \"max-age=31536000\" always;"
    log "  dynamic → proxy_pass http://127.0.0.1:8080/p/$pid/"
  else
    location_block="        alias /opt/neobrain/deployed-sites/$pid/;
        index index.html;
        try_files \$uri \$uri/ =404;
        expires 1h;
        add_header Cache-Control \"public, max-age=3600\";
        add_header Strict-Transport-Security \"max-age=31536000\" always;"
    log "  static → alias /opt/neobrain/deployed-sites/$pid/"
  fi
  # python-замена маркера на block (без sed-эскейпинга)
  ssl_conf=$(python3 -c "
import sys
s = sys.stdin.read()
block = sys.argv[1]
s = s.replace('# --- NEOBRAIN_STATIC_OR_DYNAMIC ---', block)
sys.stdout.write(s)
" "$location_block" <<< "$ssl_conf")
  echo "$ssl_conf" > "$NGINX_AVAILABLE/$slug.conf"
  log "  ✅ SSL conf записан"
  
  if ! nginx -t 2>/dev/null; then
    log "  ❌ nginx -t failed после SSL, откатываем"
    rm -f "$NGINX_ENABLED/$slug.conf"
    nginx -t 2>/dev/null || true
    python3 -c "import json;d=json.load(open('$meta'));d['status']='error';d['error']='nginx_t_ssl';json.dump(d,open('$meta','w'),indent=2)"
    continue
  fi
  systemctl reload nginx 2>/dev/null || true
  
  # --- 5. Обновляем meta: live -----------------------------------------
  python3 -c "import json;d=json.load(open('$meta'));d['status']='live';d['error']=None;json.dump(d,open('$meta','w'),indent=2)"
  log "  🎉 $host → live"
done

shopt -u nullglob
