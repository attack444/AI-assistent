#!/bin/bash
# Диагностика KB-эндпоинтов внутри контейнера (Этап 3.1)
set -u

echo "=== 1. env: proxy vars ==="
env | grep -iE 'proxy|no_proxy' || echo "(нет proxy-переменных)"

echo
echo "=== 2. curl /api/status (verbose headers) ==="
curl -sv http://127.0.0.1:8502/api/status 2>&1 | grep -E '^(>|<\s*(HTTP|Content-Type|Server|Location))'

echo
echo "=== 3. curl /api/ops/kb/stats (verbose headers) ==="
curl -sv http://127.0.0.1:8502/api/ops/kb/stats 2>&1 | grep -E '^(>|<\s*(HTTP|Content-Type|Server|Location))'

echo
echo "=== 4. python urllib GET /api/status ==="
python3 - <<'PY'
import urllib.request, urllib.error
req = urllib.request.Request('http://127.0.0.1:8502/api/status')
req.add_header('User-Agent', 'diag')
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
try:
    r = op.open(req, timeout=8)
    print('OK status=', r.status)
    print(r.read()[:300])
except urllib.error.HTTPError as e:
    print('HTTPError code=', e.code, 'headers=', dict(e.headers))
    print(e.read()[:300])
except Exception as e:
    print('EXC', type(e).__name__, e)
PY
