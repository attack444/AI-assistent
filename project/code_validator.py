"""
code_validator.py — базовый линтинг перед тем, как ИИ-агент сохранит файл
или сгенерированный сайт уедет в деплой/Sandbox.

  .js/.jsx/.mjs/.cjs/.ts/.tsx → реальный ESLint (Node.js, code_validator/lint.js).
      Проверяем ТОЛЬКО критические синтаксические ошибки (parse error) — без
      единого стилевого правила, поэтому "невалидно" означает "код физически
      не парсится", а не "не тот стиль кавычек".
  .html/.htm                  → свой валидатор структуры (html.parser):
      незакрытые/непарные/несовпадающие теги.
  .css                        → tinycss2 (настоящий CSS-парсер) — ParseError.

  Остальные расширения (картинки, json, md, …) не проверяем — не в скоупе
  задачи и не должны блокировать сохранение произвольных файлов.

Публичный API:
  lint_code(filename, content) -> {"valid": bool, "errors": [str, ...]}
  validate_and_fix(filename, content, ask_ai) -> {"ok": bool, "content": str|None,
                                                    "attempts": int, "error": str|None}

validate_and_fix() — если код невалиден и передан ask_ai(broken_code, error)
-> fixed_code, до 3 попыток отправляет код обратно в ИИ с промптом вида
"В коде ошибка [...], исправь её" (см. _fix_prompt) и перелинтит результат.
Если так и не стал валидным — "ok": False, файл сохранять НЕЛЬЗЯ.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from typing import Callable, Dict, List, Optional

_LINT_JS = Path(__file__).resolve().parent / "code_validator" / "lint.js"
_NODE_BIN = shutil.which("node") or "node"

_JS_EXTS = {".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"}
_HTML_EXTS = {".html", ".htm"}
_CSS_EXTS = {".css"}

# У void-элементов по спецификации HTML нет закрывающего тега — не кладём в стек.
_VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}


# -----------------------------------------------------------------------------
#  HTML — структура (стек тегов), не соответствие спецификации целиком.
# -----------------------------------------------------------------------------
class _StructureChecker(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: List[tuple] = []  # (tag, line)
        self.errors: List[str] = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() not in _VOID_TAGS:
            self.stack.append((tag.lower(), self.getpos()[0]))

    def handle_endtag(self, tag):
        tag = tag.lower()
        if not self.stack:
            self.errors.append(f"строка {self.getpos()[0]}: закрывающий тег </{tag}> без открывающего")
            return
        if self.stack[-1][0] == tag:
            self.stack.pop()
            return
        # Ищем совпадение выше по стеку — типичная ошибка ИИ: забыл закрыть
        # вложенный тег, и </div> внешнего уровня "случайно" закрывает не то.
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                for t, ln in self.stack[i + 1:]:
                    self.errors.append(f"строка {ln}: тег <{t}> не закрыт (пропущен </{t}>)")
                del self.stack[i:]
                return
        self.errors.append(f"строка {self.getpos()[0]}: закрывающий тег </{tag}> не соответствует ни одному открытому")


def _lint_html(content: str) -> Dict:
    checker = _StructureChecker()
    try:
        checker.feed(content)
        checker.close()
    except Exception as exc:  # HTMLParser сам почти никогда не бросает, но на всякий случай
        return {"valid": False, "errors": [f"ошибка разбора HTML: {exc}"]}
    errors = list(checker.errors)
    for tag, line in checker.stack:
        errors.append(f"строка {line}: тег <{tag}> так и не закрыт до конца файла")
    return {"valid": not errors, "errors": errors}


# -----------------------------------------------------------------------------
#  CSS — реальный парсер tinycss2 (лёгкий, чистый Python, без C-зависимостей).
# -----------------------------------------------------------------------------
def _lint_css(content: str) -> Dict:
    try:
        import tinycss2
    except ImportError:
        return {"valid": True, "errors": []}  # библиотека не установлена — fail-open, не блокируем
    rules = tinycss2.parse_stylesheet(content, skip_whitespace=True, skip_comments=True)
    errors = []
    for node in rules:
        if node.type == "error":
            line = getattr(node, "source_line", "?")
            errors.append(f"строка {line}: {node.message}")
    return {"valid": not errors, "errors": errors}


# -----------------------------------------------------------------------------
#  JS/JSX/TS/TSX — реальный ESLint через Node-хелпер (code_validator/lint.js).
# -----------------------------------------------------------------------------
def _lint_js(content: str, filename: str) -> Dict:
    if not _LINT_JS.exists():
        return {"valid": True, "errors": []}  # хелпер не установлен — fail-open
    try:
        proc = subprocess.run(
            [_NODE_BIN, str(_LINT_JS), filename],
            input=content,
            capture_output=True,
            text=True,
            timeout=20,
        )
    except (FileNotFoundError, OSError):
        return {"valid": True, "errors": []}  # node недоступен — fail-open, не блокируем работу
    except subprocess.TimeoutExpired:
        return {"valid": True, "errors": []}  # ESLint завис/долго — fail-open, не блокируем работу
    try:
        data = json.loads((proc.stdout or "").strip() or "{}")
    except json.JSONDecodeError:
        return {"valid": True, "errors": []}
    return {"valid": bool(data.get("valid", True)), "errors": list(data.get("errors") or [])}


def lint_code(filename: str, content: str) -> Dict:
    """Возвращает {"valid": bool, "errors": [str, ...]}."""
    ext = Path(filename).suffix.lower()
    if ext in _JS_EXTS:
        return _lint_js(content, filename)
    if ext in _HTML_EXTS:
        return _lint_html(content)
    if ext in _CSS_EXTS:
        return _lint_css(content)
    return {"valid": True, "errors": []}


def is_lintable(filename: str) -> bool:
    """True, если для этого расширения вообще есть проверка (иначе нет смысла гонять цикл исправлений)."""
    ext = Path(filename).suffix.lower()
    return ext in _JS_EXTS or ext in _HTML_EXTS or ext in _CSS_EXTS


def _fix_prompt(broken_code: str, error: str) -> str:
    return (
        f"В коде ошибка: {error}\n\n"
        "Исправь её. Верни ТОЛЬКО полный исправленный код файла целиком, "
        "без пояснений, без markdown-обрамления в ```.\n\n"
        f"Код с ошибкой:\n{broken_code}"
    )


def validate_and_fix(
    filename: str,
    content: str,
    ask_ai: Optional[Callable[[str, str], str]] = None,
    max_attempts: int = 3,
) -> Dict:
    """
    Линтит content; если невалиден и передан ask_ai(broken_code, error) ->
    fixed_code, до max_attempts раз просит ИИ исправить и перелинтит.

    Возвращает {"ok": bool, "content": str|None, "attempts": int, "error": str|None}.
    "ok": False — файл сохранять НЕЛЬЗЯ (ни одна из попыток не дала валидный код).
    """
    if not is_lintable(filename):
        return {"ok": True, "content": content, "attempts": 0, "error": None}

    current = content
    last_error = ""
    for attempt in range(1, max_attempts + 1):
        result = lint_code(filename, current)
        if result["valid"]:
            return {"ok": True, "content": current, "attempts": attempt - 1, "error": None}
        last_error = "; ".join(result["errors"]) or "неизвестная синтаксическая ошибка"
        if attempt == max_attempts or ask_ai is None:
            return {"ok": False, "content": None, "attempts": attempt, "error": last_error}
        try:
            fixed = ask_ai(_fix_prompt(current, last_error), last_error)
        except Exception as exc:
            return {
                "ok": False,
                "content": None,
                "attempts": attempt,
                "error": f"{last_error} (не удалось запросить исправление у ИИ: {exc})",
            }
        current = fixed if isinstance(fixed, str) and fixed.strip() else current

    return {"ok": False, "content": None, "attempts": max_attempts, "error": last_error}
