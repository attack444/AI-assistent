#!/usr/bin/env bash
# Идемпотентно добавляет WebSocket-proxy для /ws/ в боевой server-блок
# neobrain.site. Nginx не проксирует Upgrade автоматически, поэтому без этого
# блока Xterm.js получает 404 на handshake.
set -euo pipefail

# Бэкап нельзя держать в sites-enabled: nginx подхватывает все файлы каталога
# и падает на duplicate upstream. Старые .pre-ws от предыдущих запусков чистим.
mkdir -p /var/backups/neobrain
rm -f /etc/nginx/sites-enabled/neobrain-site.conf.pre-ws.* 2>/dev/null || true

insert_ws() {
  local CONF="$1"
  [ -f "$CONF" ] || return 0
  if grep -qE '^[[:space:]]*location[[:space:]]+/ws/' "$CONF"; then
    return 0
  fi
  local BACKUP="/var/backups/neobrain/$(basename "$CONF").pre-ws.$(date +%s)"
  cp "$CONF" "$BACKUP"
  if ! python3 - "$CONF" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, encoding="utf-8").read()
m = re.search(r'server_name\s+neobrain\.site(?:\s+www\.neobrain\.site)?\s*;', text)
if not m:
    raise SystemExit("no neobrain server_name")
idx = text.find("location", m.end())
if idx < 0:
    raise SystemExit("no location in server")
block = '''    location /ws/ {
        proxy_pass http://neobrain_web;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }

'''
open(path, "w", encoding="utf-8").write(text[:idx] + block + text[idx:])
PY
  then
    cp "$BACKUP" "$CONF"
    return 1
  fi
}

insert_ws /etc/nginx/sites-enabled/neobrain-site.conf || exit 1
insert_ws /etc/nginx/sites-available/neobrain-site.conf || exit 1

if nginx -t >/tmp/neobrain-nginx-test.log 2>&1; then
  systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true
  echo "[nginx] /ws/ WebSocket proxy enabled"
else
  cat /tmp/neobrain-nginx-test.log
  exit 1
fi
