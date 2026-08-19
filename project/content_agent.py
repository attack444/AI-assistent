#!/usr/bin/env python3
"""
content_agent.py — AI-агент контента для клиентских сайтов (уровень L1).

Что делает:
  1) Принимает описание страницы: текущий title/description/H1/текст (опционально),
     ключевые слова, цель (продажа/информация/лид), тон.
  2) Генерирует через LLM (DeepSeek, тот же канал, что ops_advisor/seo_advisor):
       - новый <title> (до 60 симв.)
       - meta description (150–160 симв.)
       - H1
       - SEO-текст (если запрошен) — компактный, без «воды»
  3) Валидирует результат: длина title/description, наличие ключевых слов,
     отсутствие markdown-разметки.
  4) Сохраняет ЧЕРНОВИК в content_drafts.jsonl (L1 — только предлагает,
     НЕ применяет к сайту; человек подтверждает).

Запуск:
  python content_agent.py --page "Главная — деплой статики и AI-чат" \
      --keywords "деплой статики, ai-чат, сайты" --goal sell --tone business
  python content_agent.py --html-file path/to/page.html --keywords "..." --text 1

Переменные окружения (.env):
  DEEPSEEK_API_KEY, DEEPSEEK_MODEL   — как в остальных модулях
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

# project/ в PYTHONPATH
_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from ops_advisor import _deepseek_think, _load_env  # noqa: E402

_load_env(_ROOT / ".env")

DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
DRAFTS_FILE = DATA_DIR / "content_drafts.jsonl"
LOG_FILE = DATA_DIR / "content_agent.log"


# --- Вспомогательные -----------------------------------------------------------
def _log(msg: str) -> None:
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S%z')} {msg}\n")
    except Exception:
        pass


def _save_draft(draft: Dict[str, Any]) -> None:
    try:
        DRAFTS_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(DRAFTS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(draft, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"[content_agent] не удалось сохранить черновик: {exc}")


def _extract_meta(html: str) -> Dict[str, str]:
    """Вытащить title/description/H1 из HTML (для контекста)."""
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", html, re.I)
    desc_m = re.search(
        r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)["\']',
        html, re.I,
    )
    h1_m = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", html, re.I)
    title = re.sub(r"<[^>]+>", "", title_m.group(1)).strip() if title_m else ""
    desc = desc_m.group(1).strip() if desc_m else ""
    h1 = re.sub(r"<[^>]+>", "", h1_m.group(1)).strip() if h1_m else ""
    return {"title": title[:200], "description": desc[:300], "h1": h1[:200]}


def _validate(draft: Dict[str, Any], keywords: List[str]) -> List[str]:
    """Проверка черновика: длины + ключевые слова + отсутствие markdown."""
    issues: List[str] = []
    title = draft.get("title") or ""
    desc = draft.get("description") or ""
    if not title:
        issues.append("нет title")
    elif len(title) > 60:
        issues.append(f"title длинный ({len(title)} симв., нужно ≤60)")
    if not desc:
        issues.append("нет description")
    elif len(desc) < 140 or len(desc) > 170:
        issues.append(f"description длина {len(desc)} (нужно ~150–160)")
    if not draft.get("h1"):
        issues.append("нет H1")
    text = draft.get("text") or ""
    if draft.get("include_text") and len(text) < 200:
        issues.append(f"SEO-текст слишком короткий ({len(text)} симв.)")
    joined = f"{title}\n{desc}\n{draft.get('h1', '')}\n{text}".lower()


    def _kw_ok(kw: str) -> bool:
        """Слово/фраза есть в тексте с учётом русской морфологии:
        сравниваем по основе (первые 4 символа для слов длиннее 4)."""
        k = kw.lower()
        if k in joined:
            return True
        # Фраза: проверяем каждое слово по основе
        for word in k.split():
            if len(word) > 4:
                word = word[:4]
            if word not in joined:
                return False
        return True

    missing = [kw for kw in keywords if kw and not _kw_ok(kw)]
    if missing:
        issues.append(f"нет ключевых слов в черновике: {', '.join(missing)}")
    if re.search(r"[#*`\[\]]", title + desc):
        issues.append("присутствует markdown-разметка в title/description")
    return issues


# --- Промпт --------------------------------------------------------------------
def _build_prompt(ctx: Dict[str, Any]) -> str:
    parts = [
        "Ты — AI-агент контента для клиентского сайта. Создай SEO-тексты по ТЗ.",
        "Формат ответа (строго, по-русски, БЕЗ markdown-разметки, каждый блок с новой строки):",
        "TITLE: <до 60 символов>",
        "DESCRIPTION: <150–160 символов, с ключевыми словами>",
        "H1: <до 80 символов, уникальный>",
    ]
    if ctx.get("include_text"):
        parts.append("TEXT: <SEO-текст 300–600 символов, 2–4 абзаца, продающий/информационный, без «воды», с ключевыми словами>")
    parts.append("")
    parts.append(f"Страница: {ctx.get('page') or '—'}")
    if ctx.get("current"):
        cur = ctx["current"]
        parts.append("Текущие мета (для ориентира, не обязательно сохранять):")
        if cur.get("title"):
            parts.append(f"  title: {cur['title']}")
        if cur.get("description"):
            parts.append(f"  description: {cur['description']}")
        if cur.get("h1"):
            parts.append(f"  h1: {cur['h1']}")
    parts.append(f"Ключевые слова: {', '.join(ctx.get('keywords') or [])}")
    parts.append(f"Цель страницы: {ctx.get('goal')}")
    parts.append(f"Тон: {ctx.get('tone')}")
    parts.append("")
    parts.append("Правила: не выдумывай факты, которых нет в ТЗ; без восклицаний и CAPS; ")
    parts.append("ключевые слова должны встречаться естественно; title и H1 не должны дублироваться дословно.")
    return "\n".join(parts)


# --- Главная логика ------------------------------------------------------------
def run_content_agent(
    *,
    page: str = "",
    keywords: Optional[List[str]] = None,
    goal: str = "информация",
    tone: str = "деловой",
    include_text: bool = False,
    html: str = "",
) -> Dict[str, Any]:
    """Один прогон контент-агента. Возвращает черновик + валидацию."""
    started = time.time()
    keywords = [k.strip() for k in (keywords or []) if k.strip()]
    ctx = {
        "page": page,
        "keywords": keywords,
        "goal": goal,
        "tone": tone,
        "include_text": include_text,
    }
    if html:
        ctx["current"] = _extract_meta(html)
    _log(f"start page={page!r} keywords={keywords} goal={goal}")

    llm = _deepseek_think(_build_prompt(ctx), "Сгенерируй SEO-тексты по ТЗ.", max_tokens=1200)
    draft: Dict[str, Any] = {
        "page": page,
        "title": "", "description": "", "h1": "", "text": "",
        "include_text": include_text,
    }
    if llm.get("ok"):
        # Разбираем блочный ответ: TITLE:/DESCRIPTION:/H1:/TEXT:
        text = llm["text"]
        for label, key in (("TITLE:", "title"), ("DESCRIPTION:", "description"), ("H1:", "h1"), ("TEXT:", "text")):
            m = re.search(rf"^{re.escape(label)}\s*(.+)$", text, re.M)
            if m:
                draft[key] = m.group(1).strip()
        if not draft["title"] and not draft["description"] and not draft["h1"]:
            # Ответ без меток — берём целиком как title (fallback)
            draft["title"] = text.strip()[:200]

    draft["issues"] = _validate(draft, keywords) if llm.get("ok") else ["LLM не ответил"]
    draft["llm_ok"] = bool(llm.get("ok"))
    draft["model"] = llm.get("model")

    result: Dict[str, Any] = {
        "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "page": page,
        "keywords": keywords,
        "goal": goal,
        "tone": tone,
        "llm": {"ok": llm.get("ok"), "model": llm.get("model"), "error": llm.get("error")},
        "draft": draft,
        "valid": not draft["issues"],
        "applied": False,  # L1: никогда не применяем автоматически
        "duration_s": round(time.time() - started, 1),
    }

    if llm.get("ok"):
        _save_draft({k: v for k, v in result.items() if k != "duration_s"})

    _log(f"done ok={llm.get('ok')} valid={result['valid']} issues={draft['issues']}")
    return result


# --- CLI -----------------------------------------------------------------------
def main() -> int:
    p = argparse.ArgumentParser(description="AI-агент контента для сайтов (L1, черновик)")
    p.add_argument("--page", default="", help="название/URL страницы")
    p.add_argument("--keywords", default="", help="ключевые слова через запятую")
    p.add_argument("--goal", default="информация", help="цель: продажа/информация/лид")
    p.add_argument("--tone", default="деловой", help="тон: деловой/дружелюбный/экспертный")
    p.add_argument("--html-file", default="", help="путь к HTML страницы (для контекста текущих мета)")
    p.add_argument("--text", action="store_true", help="генерировать SEO-текст (TEXT)")
    args = p.parse_args()

    html = ""
    if args.html_file:
        try:
            html = Path(args.html_file).read_text(encoding="utf-8", errors="ignore")
        except OSError as exc:
            print(f"Не прочитать HTML: {exc}")
            return 1

    keywords = [k.strip() for k in args.keywords.split(",") if k.strip()] if args.keywords else []
    res = run_content_agent(
        page=args.page,
        keywords=keywords,
        goal=args.goal,
        tone=args.tone,
        include_text=args.text,
        html=html,
    )

    print("=" * 60)
    print(f"Страница: {res.get('page')} | модель: {res.get('llm', {}).get('model')} | валиден: {res.get('valid')}")
    if res.get("llm", {}).get("error"):
        print("Ошибка LLM:", res["llm"]["error"])
    else:
        d = res["draft"]
        print(f"TITLE:       {d.get('title')}")
        print(f"DESCRIPTION: {d.get('description')}")
        print(f"H1:          {d.get('h1')}")
        if d.get("text"):
            print(f"TEXT:\n{d.get('text')}")
        if d.get("issues"):
            print("Проблемы валидации:", "; ".join(d["issues"]))
        else:
            print("Валидация пройдена ✓")
    print(f"Черновик сохранён: {DRAFTS_FILE} (НЕ применён — L1)")
    print("=" * 60)
    return 0 if res.get("llm", {}).get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
