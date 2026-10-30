#!/usr/bin/env bash
# =============================================================================
#  smoke.sh — быстрая проверка всех критичных URL и данных.
#
#  Использование:
#    bash smoke.sh              # все проверки
#    bash smoke.sh --quiet      # только ошибки
#
#  Плюс в том, что 20 проверок за 5 секунд — увидишь проблемы сразу после
#  деплоя, а не через 2 дня когда игрок пожалуется.
# =============================================================================
set -uo pipefail

QUIET="${1:-}"
FAIL=0
PASS=0

log() { [ "$QUIET" = "--quiet" ] || echo "$*"; }
ok()   { PASS=$((PASS+1)); log "  ✓ $*"; }
err()  { FAIL=$((FAIL+1)); echo "  ✗ $*" >&2; }

# --- HTTP-проверки -------------------------------------------------------
log "=== HTTP: 5mb2.ru ==="
check_http() {
  local url="$1" expected="$2" name="$3"
  local code
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$url" 2>/dev/null || echo "000")
  if [ "$code" = "$expected" ]; then ok "$name ($code)"; else err "$name → $code (ожидалось $expected)"; fi
}

check_http "https://5mb2.ru/" 200 "5mb2 главная"
check_http "https://5mb2.ru/games" 301 "5mb2 /games → 301"
check_http "https://5mb2.ru/games/login" 200 "5mb2 логин"
check_http "https://5mb2.ru/games/catalog" 200 "5mb2 каталог"
check_http "https://5mb2.ru/games/credits" 200 "5mb2 правила кредитов"
check_http "https://5mb2.ru/games/terms" 200 "5mb2 соглашение"
check_http "https://5mb2.ru/games/privacy" 200 "5mb2 конфиденциальность"
check_http "https://5mb2.ru/static/games/ocean-2048/index.html" 200 "5mb2 игра"

log ""
log "=== HTTP: neobrain.site ==="
# /neobrain — осознанный 301 на / (pages.js: pages.get("/neobrain") → redirect).
# Раньше здесь ожидался 200, поэтому smoke всегда давал ложный FAIL.
check_http "https://neobrain.site/" 200 "neobrain лендинг"
check_http "https://neobrain.site/neobrain" 301 "neobrain → / (канон)"
check_http "https://neobrain.site/neobrain/plans" 200 "neobrain тарифы"
check_http "https://neobrain.site/neobrain/login" 200 "neobrain логин"

log ""
log "=== API: гость (должен быть 401/403) ==="
check_http "https://5mb2.ru/api/games/leaderboard/ocean-2048" 200 "leaderboard (публично)"
check_http "https://5mb2.ru/games-api/me/wallet" 401 "wallet (гость)"
check_http "https://5mb2.ru/games-api/me/grants" 401 "grants (гость)"
check_http "https://5mb2.ru/games-api/auth/me" 401 "auth/me (гость)"
check_http "https://neobrain.site/api/games/leaderboard/ocean-2048" 200 "leaderboard (neobrain)"

# --- БД-проверки ---------------------------------------------------------
log ""
log "=== БД ==="
db_check() {
  local sql="$1" name="$2" min="$3"
  local val
  val=$(docker exec ai-helper-db psql -U aihelper -d neobrain -tAc "$sql" 2>/dev/null | tr -d ' \n' || echo "0")
  if [ -z "$val" ]; then val=0; fi
  if [ "$val" -ge "$min" ]; then ok "$name = $val"; else err "$name = $val (ожидалось >= $min)"; fi
}

db_check "SELECT COUNT(*) FROM games" "games" 1
db_check "SELECT COUNT(*) FROM users" "users" 1
db_check "SELECT COUNT(*) FROM game_users" "game_users" 0

log ""
log "=== Контейнеры ==="
for name in neobrain-web ai-helper-db ai-helper-redis; do
  state=$(docker inspect -f '{{.State.Status}}' "$name" 2>/dev/null || echo "missing")
  if [ "$state" = "running" ]; then ok "контейнер $name"; else err "контейнер $name → $state"; fi
done

# --- Итог ----------------------------------------------------------------
log ""
log "─────────────────────────────────"
if [ "$FAIL" -eq 0 ]; then
  echo "✓ SMOKE OK: $PASS/$PASS проверок"
  exit 0
else
  echo "✗ SMOKE FAIL: $FAIL ошибок, $PASS прошло"
  exit 1
fi
