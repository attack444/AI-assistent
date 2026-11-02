#!/usr/bin/env bash
# Идемпотентно добавляет WebSocket-proxy для /ws/ в боевой server-блок
# neobrain.site. Nginx не проксирует Upgrade автоматически, поэтому без этого
# блока Xterm.js получает 404 на handshake.
set -euo pipefail
CONF="/etc/nginx/sites-available/neobrain-site.conf"
[ -f "$CONF" ] || exit 0
if grep -qE '^[[:space:]]*location[[:space:]]+/ws/' "$CONF"; then
  exit 0
fi
BACKUP="${CONF}.pre-ws.$(date +%s)"
cp "$CONF" "$BACKUP"
python3 - "$CONF" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, encoding="utf-8").read()
# Нас интересует HTTPS-server neobrain.site, а не HTTP-редирект.
m = re.search(r'listen\s+443[^;]*;', text)
if not m:
    raise SystemExit("no 443 listen")
start = m.start()
idx = text.find("location / {", start)
if idx < 0:
    raise SystemExit("no location /")
block = '''    location /ws/ {
        proxy_pass http://127.0.0.1:8080;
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
if nginx -t >/tmp/neobrain-nginx-test.log 2>&1; then
  systemctl reload nginx 2>/dev/null || nginx -s reload 2>/dev/null || true
  echo "[nginx] /ws/ WebSocket proxy enabled"
else
  cp "$BACKUP" "$CONF"
  cat /tmp/neobrain-nginx-test.log
  exit 1
fi
