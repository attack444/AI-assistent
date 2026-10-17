#!/usr/bin/env bash
# =============================================================================
#  i18n-check.sh — проверка переводов.
#
#  Сканирует .ejs и .js на data-i18n="key", проверяет:
#    1) ключ есть в i18n.js
#    2) есть перевод ru (обязательно)
#    3) есть перевод en (предупреждение)
#    4) неиспользуемые ключи (в i18n.js есть, нигде не применяется)
#
#  Зачем: мы регулярно правим модалки, кнопки, тексты. Легко забыть перевод
#  — игрок видит русский текст в английском интерфейсе или наоборот.
# =============================================================================
set -uo pipefail

GAME_DIR="/opt/ai-helper/neobrain/services/web/src/public/games/ocean-2048"
I18N="$GAME_DIR/js/i18n.js"
VIEWS="$GAME_DIR"
JS_DIR="$GAME_DIR/js"

FAIL=0
WARN=0

if [ ! -f "$I18N" ]; then
  echo "ОШИБКА: $I18N не найден" >&2
  exit 1
fi

# --- 1. Извлечь все ключи из i18n.js -------------------------------------
echo "=== Читаю ключи из i18n.js ==="
KEYS_ALL=$(grep -oE '"[a-zA-Z][a-zA-Z0-9_.-]+":\{ru:' "$I18N" | sed 's/":{ru://' | sed 's/^"//' | sort -u)
KEYS_COUNT=$(echo "$KEYS_ALL" | grep -c . || true)
echo "  Найдено ключей в i18n.js: $KEYS_COUNT"

# Ключи без en (только ru)
KEYS_NO_EN=$(grep -oE '"[a-zA-Z][a-zA-Z0-9_.-]+":\{ru:"[^"]*"\}' "$I18N" | grep -oE '^"[^"]+"' | sed 's/^"//;s/"$//' | sort -u)
NO_EN_COUNT=$(echo "$KEYS_NO_EN" | grep -c . || true)
if [ "$NO_EN_COUNT" -gt 0 ]; then
  echo "  ⚠ Ключей без en-перевода: $NO_EN_COUNT"
  WARN=$((WARN + NO_EN_COUNT))
fi

# --- 2. Извлечь ключи из HTML/EJS/JS -------------------------------------
echo ""
echo "=== Сканирую использования data-i18n ==="
USED_KEYS=$(grep -rhoE 'data-i18n[a-z-]*="[a-zA-Z][a-zA-Z0-9_.-]+"' "$VIEWS" --include='*.html' --include='*.ejs' 2>/dev/null | grep -oE '"[a-zA-Z][a-zA-Z0-9_.-]+"' | tr -d '"' | sort -u)
USED_KEYS_JS=$(grep -rhoE 'c\("[a-zA-Z][a-zA-Z0-9_.-]+"' "$JS_DIR" --include='*.js' 2>/dev/null | grep -oE '"[a-zA-Z][a-zA-Z0-9_.-]+"' | tr -d '"' | sort -u)
USED_ALL=$(printf '%s\n%s\n' "$USED_KEYS" "$USED_KEYS_JS" | grep -v '^$' | sort -u)
USED_COUNT=$(echo "$USED_ALL" | grep -c . || true)
echo "  Найдено использований: $USED_COUNT"

# --- 3. Ключи в HTML без перевода ---------------------------------------
echo ""
echo "=== Ключи без перевода (в HTML есть, в i18n.js нет) ==="
MISSING=$(comm -23 <(echo "$USED_ALL") <(echo "$KEYS_ALL"))
MISSING_COUNT=$(echo "$MISSING" | grep -c . || true)
if [ "$MISSING_COUNT" -gt 0 ]; then
  echo "$MISSING" | sed 's/^/  ✗ /'
  FAIL=$((FAIL + MISSING_COUNT))
else
  echo "  ✓ Все ключи из HTML есть в i18n.js"
fi

# --- 4. Неиспользуемые ключи (в i18n.js есть, нигде нет) ----------------
echo ""
echo "=== Неиспользуемые ключи (в i18n.js есть, нигде нет) ==="
UNUSED=$(comm -13 <(echo "$USED_ALL") <(echo "$KEYS_ALL"))
UNUSED_COUNT=$(echo "$UNUSED" | grep -c . || true)
if [ "$UNUSED_COUNT" -gt 0 ]; then
  echo "$UNUSED" | head -10 | sed 's/^/  ⚠ /'
  if [ "$UNUSED_COUNT" -gt 10 ]; then
    echo "  ... и ещё $((UNUSED_COUNT - 10))"
  fi
  WARN=$((WARN + UNUSED_COUNT))
else
  echo "  ✓ Все ключи используются"
fi

# --- 5. Итог ------------------------------------------------------------
echo ""
echo "─────────────────────────────────"
if [ "$FAIL" -eq 0 ]; then
  echo "✓ I18N OK: $KEYS_COUNT ключей, $USED_COUNT использований ($WARN предупреждений)"
  exit 0
else
  echo "✗ I18N FAIL: $FAIL ключей без перевода, $WARN предупреждений"
  exit 1
fi
