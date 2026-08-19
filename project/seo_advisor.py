#!/usr/bin/env python3
"""
seo_advisor.py — AI-агент SEO-аудита клиентских сайтов (READ-ONLY).

Что делает:
  1) Собирает «SEO-снапшот» сайта БЕЗ изменений:
       - технический аудит (audit_site_directory из seo_automation): title,
         description, H1, canonical, charset, viewport по страницам
       - содержимое ключевых страниц (главная + первые N) для контент-анализа
       - размер/количество страниц, наличие robots.txt/sitemap.xml
  2) Вызывает LLM (DeepSeek) — тот же канал, что ops_advisor (stdlib, urllib).
  3) Получает структурированный ответ: РЕЗЮМЕ + ПРОБЛЕМЫ с приоритетами
     [P0]/[P1]/[P2] и конкретными рекомендациями по-русски.
  4) Пишет рекомендацию в журнал seo_recommendations.jsonl.
  5) НЕ меняет сайт: только читает и предлагает (уровень L0–L1 плана).

Запуск:
  python seo_advisor.py --site /opt/sites/p1234 --base https://neobrain.ru/sites/p1234/
  python seo_advisor.py --site /opt/sites/p1234 --base https://... --max-pages 5
  SEO_REPORTS_DIR=/root/.ai-helper/seo-reports python seo_advisor.py --all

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
from typing import Any, Dict, List

# project/ в PYTHONPATH
_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

# Переиспользуем LLM-канал и загрузчик .env из ops_advisor (тот же канал DeepSeek).
from ops_advisor import _deepseek_think, _load_env  # noqa: E402

import seo_automation as seo  # noqa: E402

_load_env(_ROOT / ".env")

DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
RECOMMENDATIONS_FILE = DATA_DIR / "seo_recommendations.jsonl"
LOG_FILE = DATA_DIR / "seo_advisor.log"


# --- Вспомогательные -----------------------------------------------------------
def _log(msg: str) -> None:
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S%z')} {msg}\n")
    except Exception:
        pass


def _strip_html(text: str, limit: int = 1500) -> str:
    """Вытащить читаемый текст из HTML (без тэгов), обрезать."""
    text = re.sub(r"<script[\s\S]*?</script>", " ", text, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


def _save_recommendation(rec: Dict[str, Any]) -> None:
    try:
        RECOMMENDATIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(RECOMMENDATIONS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"[seo_advisor] не удалось сохранить рекомендацию: {exc}")


# --- Сбор SEO-фактов -----------------------------------------------------------
def _site_snapshot(site_root: Path, base_url: str, *, max_pages: int = 6) -> Dict[str, Any]:
    """Собрать SEO-снапшот сайта: тех-аудит + тексты страниц."""
    root = site_root.resolve()
    snap: Dict[str, Any] = {
        "site_root": str(root),
        "base_url": base_url,
        "is_dir": root.is_dir(),
        "error": None,
    }
    if not root.is_dir():
        snap["error"] = f"Нет директории: {root}"
        return snap

    # robots / sitemap
    robots = root / "robots.txt"
    sitemap = root / "sitemap.xml"
    snap["robots_txt"] = robots.is_file()
    snap["sitemap_xml"] = sitemap.is_file()
    if sitemap.is_file():
        try:
            snap["sitemap_size"] = len(sitemap.read_text(encoding="utf-8", errors="ignore"))
        except OSError:
            snap["sitemap_size"] = -1

    # Технический аудит всех indexable HTML
    audit = seo.audit_site_directory(root, base_url)
    snap["audit_summary"] = audit.get("summary")
    snap["audit_results"] = audit.get("results", [])[:20]

    # Тексты ключевых страниц (главная + первые max_pages-1)
    html_files: List[Path] = []
    for p in sorted(root.rglob("*.html")):
        if not p.name.startswith(".") and len(html_files) < max_pages:
            html_files.append(p)
    pages: List[Dict[str, Any]] = []
    for p in html_files:
        rel = p.relative_to(root).as_posix()
        url = base_url.rstrip("/") + "/" if rel == "index.html" else (base_url.rstrip("/") + "/" + rel)
        try:
            html = p.read_text(encoding="utf-8", errors="ignore")
            title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", html, re.I)
            pages.append({
                "url": url,
                "title": (title_m.group(1).strip()[:120] if title_m else "")[:120],
                "text": _strip_html(html, 1200),
            })
        except OSError:
            continue
    snap["pages"] = pages
    return snap


def build_advice_text(snap: Dict[str, Any]) -> str:
    """Компактное текстовое представление SEO-снапшота для LLM."""
    parts: List[str] = []
    parts.append(f"Сайт: {snap.get('base_url')} (корень: {snap.get('site_root')})")
    parts.append(f"robots.txt: {snap.get('robots_txt')}, sitemap.xml: {snap.get('sitemap_xml')}")
    parts.append(f"Технический аудит: {json.dumps(snap.get('audit_summary'), ensure_ascii=False)}")
    results = snap.get("audit_results") or []
    issues_rows = [r for r in results if r.get("issues")]
    parts.append(f"Страниц с проблемами: {len(issues_rows)} из {len(results)}")
    for r in issues_rows[:15]:
        parts.append(f"  - {r.get('url')}: {'; '.join(r.get('issues') or [])}")
    parts.append("--- Содержимое ключевых страниц (для контент-анализа) ---")
    for pg in (snap.get("pages") or [])[:6]:
        parts.append(f"=== {pg.get('url')} === {pg.get('title')}")
        parts.append(pg.get("text", "")[:1000])
    return "\n".join(parts)


# --- Промпт --------------------------------------------------------------------
SYSTEM_PROMPT = """Ты — AI-агент SEO-аудита клиентского сайта AI Helper (READ-ONLY).
Твоя задача: по SEO-снапшоту дать КРАТКИЙ диагноз и приоритетный план улучшений.
Ты НЕ вносишь изменения в сайт — только предлагаешь, человек подтверждает.

Формат ответа (строго, по-русски, без markdown-разметки):
1) РЕЗЮМЕ — 2-3 строки: что в порядке, что под угрозой для индексации/трафика.
2) ПРОБЛЕМЫ — список с приоритетом:
   [P0] критично (сайт не индексируется / тех. ошибки, блокирующие ранжирование)
   [P1] важно (мета-теги, дубли, отсутствие sitemap/robots, скорость)
   [P2] улучшение (контент, семантика, внутренняя перелинковка)
   Для каждой: симптом → вероятная причина → КОНКРЕТНАЯ рекомендация по фиксу
   (правки title/description/H1, robots.txt, sitemap, структура заголовков).
3) ИТОГ — одна строка: что сделать первым делом.

Правила:
- Не выдумывай факты: опирайся ТОЛЬКО на снапшот.
- Рекомендации должны быть выполнимыми для статического сайта или WordPress.
- Если всё хорошо — так и скажи кратко (P2-идеи допустимы, без «воды»).
- Не предлагай платные сервисы, не упоминай политику — только SEO."""


# --- Главная логика ------------------------------------------------------------
def run_seo_advisor(site_root: Path, base_url: str, *, max_pages: int = 6) -> Dict[str, Any]:
    """Один проход SEO-аудита сайта. Возвращает полный результат."""
    started = time.time()
    root = Path(site_root)
    base = base_url.rstrip("/") + "/"
    _log(f"start site={root} base={base}")

    snapshot = _site_snapshot(root, base, max_pages=max_pages)
    if snapshot.get("error"):
        return {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "site": str(root),
            "base_url": base,
            "ok": False,
            "error": snapshot["error"],
        }

    advice = _deepseek_think(SYSTEM_PROMPT, build_advice_text(snapshot), max_tokens=2200)

    result: Dict[str, Any] = {
        "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "site": str(root),
        "base_url": base,
        "snapshot": {
            "robots_txt": snapshot.get("robots_txt"),
            "sitemap_xml": snapshot.get("sitemap_xml"),
            "audit_summary": snapshot.get("audit_summary"),
            "pages": [{"url": p.get("url"), "title": p.get("title")} for p in (snapshot.get("pages") or [])],
        },
        "llm": {"ok": advice.get("ok"), "model": advice.get("model"), "error": advice.get("error")},
        "advice": advice.get("text", "") if advice.get("ok") else "",
        "duration_s": round(time.time() - started, 1),
    }

    if advice.get("ok"):
        _save_recommendation({
            "ts": result["ts"],
            "site": str(root),
            "base_url": base,
            "advice": result["advice"],
            "model": advice.get("model"),
        })

    _log(f"done ok={advice.get('ok')} duration={result['duration_s']}s")
    return result


# --- CLI -----------------------------------------------------------------------
def main() -> int:
    p = argparse.ArgumentParser(description="AI-агент SEO-аудита (read-only)")
    p.add_argument("--site", default=os.environ.get("SEO_SITE", ""), help="путь к директории сайта")
    p.add_argument("--base", default=os.environ.get("SEO_BASE_URL", ""), help="базовый URL сайта")
    p.add_argument("--max-pages", type=int, default=6, help="сколько страниц читать для контент-анализа")
    p.add_argument("--all", action="store_true", help="просканировать все public-сайты из META_DIR")
    args = p.parse_args()

    if args.all:
        meta_dir = Path(os.environ.get("PUBLIC_META_DIR", "/root/.ai-helper/public-sites"))
        sites_root = Path(os.environ.get("SITES_ROOT", "/opt/sites"))
        base_host = os.environ.get("SEO_BASE_URL", "https://neobrain.ru").rstrip("/")
        found = 0
        if meta_dir.is_dir():
            for meta_file in sorted(meta_dir.glob("p*.json")):
                try:
                    data = json.loads(meta_file.read_text(encoding="utf-8"))
                except Exception:
                    continue
                name = data.get("name") or meta_file.stem
                if not name.startswith("p"):
                    continue
                root = sites_root / name
                if not root.is_dir():
                    continue
                found += 1
                res = run_seo_advisor(root, f"{base_host}/sites/{name}/", max_pages=args.max_pages)
                _print_result(res)
        if found == 0:
            print("Не найдено public-сайтов (META_DIR пуст).")
        return 0

    if not args.site or not args.base:
        p.error("укажи --site и --base (или --all)")

    res = run_seo_advisor(args.site, args.base, max_pages=args.max_pages)
    _print_result(res)
    return 0 if res.get("llm", {}).get("ok") else 1


def _print_result(res: Dict[str, Any]) -> None:
    print("=" * 60)
    print(f"Сайт: {res.get('base_url')}")
    print(f"LLM: {res.get('llm', {}).get('model')} ok={res.get('llm', {}).get('ok')}")
    if res.get("llm", {}).get("error"):
        print("Ошибка LLM:", res["llm"]["error"])
    else:
        print(res.get("advice", ""))
    print("=" * 60)


if __name__ == "__main__":
    sys.exit(main())
