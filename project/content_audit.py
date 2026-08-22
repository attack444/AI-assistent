#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
content_audit.py — плановый контент-аудит сайтов (Этап D).

Запускается по cron (например, раз в сутки). Проходит по HTML-файлам сайтов
и ищет признаки устаревшего/сломанного контента, чтобы предложить правки:

  * заглушки/плейсхолдеры (lorem ipsum, TODO, "здесь будет", "пример текста")
  * устаревшие года в тексте (напр. «© 2023», «в 2022 году») — кандидаты на актуализацию
  * пустые/почти пустые страницы (< 200 символов текста)
  * битые внутренние ссылки (href на несуществующий локальный файл)
  * отсутствие robots.txt / sitemap.xml

Результаты пишутся в content_drafts.jsonl (JSONL), который читает
vk-listener.js (черновик → VK → подтверждение → правка) и панель /console.

Режимы:
  python3 content_audit.py --check   — только отчёт (пишет черновики, НЕ меняет файлы)
  python3 content_audit.py --apply   — применить безопасные правки (замена годов/заглушек)
  python3 content_audit.py --sites 5mb2,ai --check — только указанные сайты

Файлы-кандидаты на правку:
  content_drafts.jsonl — черновики {site, path, issue, suggestion, at, applied}
  (располагается рядом со скриптом, т.е. /opt/ai-helper/project/)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Tuple

SELF_DIR = Path(__file__).resolve().parent
DRAFTS_FILE = SELF_DIR / "content_drafts.jsonl"

# Heartbeat для панели /console/agents: пишем last_seen в общий state-файл
# (vk-listener.js тоже туда пишет). Файл доступен и хосту, и контейнеру app
# (mount /opt/vk-listener).
AGENTS_STATE_FILE = Path("/opt/vk-listener/agents_state.json")


def touch_heartbeat() -> None:
    try:
        state: Dict = {}
        if AGENTS_STATE_FILE.is_file():
            try:
                state = json.loads(AGENTS_STATE_FILE.read_text(encoding="utf-8"))
                if not isinstance(state, dict):
                    state = {}
            except Exception:
                state = {}
        state["last_seen"] = datetime.now().astimezone().isoformat(timespec="seconds")
        AGENTS_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        AGENTS_STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        # не критично для аудита — панель просто не покажет last_seen
        pass

# Корни сайтов (на хосте). В контейнере — /opt/sites (bind /var/ai-helper/sites).
SITES_ROOT = Path("/var/ai-helper/sites")
if not SITES_ROOT.is_dir():
    SITES_ROOT = Path("/opt/sites")

# Сколько дней "старости" года считать подозрительным (текущий год - N)
STALE_YEAR_BACK = 1

# Признаки заглушек/плейсхолдеров
PLACEHOLDER_RE = re.compile(
    r"(lorem\s+ipsum|здесь\s+будет|здесь\s+должен|пример\s+текста|"
    r"todo|fixme|xxx|заглушк|placeholder|put\s+your|your\s+content|"
    r"text\s+here|sample\s+text|content\s+goes\s+here)",
    re.IGNORECASE,
)

# Годы в тексте (для детекции устаревших)
YEAR_RE = re.compile(r"(?:©|в|с|до|по)?\s*(19\d{2}|20\d{2})")

# HTML-файлы, которые не трогаем (служебные)
SKIP_PARTS = ("wp-includes", "wp-admin", "wp-content/plugins", "node_modules", ".git")


def _iter_site_files(site: str) -> List[Path]:
    """Возвращает все index.html / *.html файлы сайта (без wp-includes/wp-admin)."""
    root = SITES_ROOT / site
    if not root.is_dir():
        return []
    out: List[Path] = []
    for p in root.rglob("*.html"):
        rel = p.as_posix().lower()
        if any(s in rel for s in SKIP_PARTS):
            continue
        out.append(p)
    # приоритет: index.html в корне — первым
    out.sort(key=lambda p: (p.parent != root, p.as_posix()))
    return out[:60]


def _read_text(p: Path) -> str:
    try:
        return p.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def _strip_html(html: str) -> str:
    """Убирает теги/скрипты/стили → остаётся текст."""
    html = re.sub(r"<script.*?</script>", " ", html, flags=re.DOTALL | re.IGNORECASE)
    html = re.sub(r"<style.*?</style>", " ", html, flags=re.DOTALL | re.IGNORECASE)
    html = re.sub(r"<!--.*?-->", " ", html, flags=re.DOTALL)
    html = re.sub(r"<[^>]+>", " ", html)
    return re.sub(r"\s+", " ", html).strip()


def _local_links(html: str, base: Path) -> List[str]:
    """Все локальные href (не http/https/#/mailto)."""
    out: List[str] = []
    for m in re.finditer(r'href=["\']([^"\']+)["\']', html, flags=re.IGNORECASE):
        href = m.group(1)
        if not href or href.startswith(("http://", "https://", "#", "mailto:", "tel:", "//")):
            continue
        out.append(href)
    return out


def _resolve_local_href(base: Path, href: str) -> Path:
    href = href.split("#")[0].split("?")[0]
    if not href:
        return base
    target = (base.parent / href).resolve()
    return target


def audit_site(site: str) -> List[Dict]:
    """Проверяет один сайт, возвращает список проблем (черновиков)."""
    issues: List[Dict] = []
    files = _iter_site_files(site)
    if not files:
        issues.append({
            "site": site, "path": "", "issue": "no_html", "severity": "warn",
            "suggestion": f"В {SITES_ROOT / site} не найдены HTML-файлы",
        })
        return issues

    now = datetime.now()
    for p in files:
        html = _read_text(p)
        if not html:
            issues.append({
                "site": site, "path": p.as_posix(), "issue": "empty_file",
                "severity": "warn", "suggestion": "Файл пуст или не читается",
            })
            continue

        text = _strip_html(html)
        rel = p.relative_to(SITES_ROOT / site).as_posix()

        # 1. Пустая/почти пустая страница
        if len(text) < 200:
            issues.append({
                "site": site, "path": p.as_posix(), "issue": "almost_empty",
                "severity": "warn", "suggestion": f"Страница почти пустая: {len(text)} символов текста",
            })

        # 2. Заглушки/плейсхолдеры
        for m in PLACEHOLDER_RE.finditer(text):
            snippet = text[max(0, m.start() - 30): m.end() + 40]
            issues.append({
                "site": site, "path": p.as_posix(), "issue": "placeholder",
                "severity": "info", "suggestion": f"Похоже на заглушку: «{snippet}…»",
            })
            break  # одно на файл, чтобы не спамить

        # 3. Устаревшие годы
        for m in YEAR_RE.finditer(text):
            year = int(m.group(1))
            if 1900 <= year <= now.year - STALE_YEAR_BACK:
                snippet = text[max(0, m.start() - 30): m.end() + 30]
                issues.append({
                    "site": site, "path": p.as_posix(), "issue": "stale_year",
                    "severity": "info",
                    "suggestion": f"Возможно устаревший год ({year}): «{snippet}…»",
                })
                break  # одно на файл

        # 4. Битые внутренние ссылки
        for href in _local_links(html, p):
            target = _resolve_local_href(p, href)
            if not target.exists():
                issues.append({
                    "site": site, "path": p.as_posix(), "issue": "broken_link",
                    "severity": "warn", "suggestion": f"Битая ссылка → {href}",
                })
                break  # одно на файл

    # 5. SEO-файлы
    for seo in ("robots.txt", "sitemap.xml"):
        if not (SITES_ROOT / site / seo).is_file():
            issues.append({
                "site": site, "path": seo, "issue": "missing_seo",
                "severity": "info", "suggestion": f"Нет {seo}",
            })

    return issues


def save_drafts(issues: List[Dict]) -> int:
    """Дописывает новые черновики в content_drafts.jsonl (не дублируя)."""
    new_count = 0
    now = datetime.now().isoformat(timespec="seconds")
    existing = set()
    if DRAFTS_FILE.is_file():
        for line in DRAFTS_FILE.read_text(encoding="utf-8").splitlines():
            try:
                d = json.loads(line)
                existing.add((d.get("site"), d.get("path"), d.get("issue")))
            except Exception:
                pass
    rows = []
    for it in issues:
        key = (it.get("site"), it.get("path"), it.get("issue"))
        if key in existing:
            continue
        rows.append({"at": now, "applied": False, **it})
        new_count += 1
    if rows:
        with DRAFTS_FILE.open("a", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
    return new_count


def apply_drafts() -> Tuple[int, int]:
    """Применяет безопасные правки к подтверждённым черновикам (applied=true)."""
    if not DRAFTS_FILE.is_file():
        return 0, 0
    applied = 0
    failed = 0
    lines = DRAFTS_FILE.read_text(encoding="utf-8").splitlines()
    out: List[str] = []
    for line in lines:
        try:
            d = json.loads(line)
        except Exception:
            out.append(line)
            continue
        if d.get("applied") or d.get("issue") not in ("stale_year", "placeholder"):
            out.append(line)
            continue
        path = d.get("path", "")
        suggestion = d.get("suggestion", "")
        # Правка только для годовых замен, без повреждения HTML
        if d.get("issue") == "stale_year":
            try:
                p = Path(path)
                if not p.is_file():
                    failed += 1
                    out.append(line)
                    continue
                txt = p.read_text(encoding="utf-8", errors="ignore")
                m = YEAR_RE.search(_strip_html(txt))
                if not m:
                    out.append(line)
                    continue
                old_year = m.group(1)
                new_year = str(datetime.now().year)
                txt2 = txt.replace(old_year, new_year, 1)
                if txt2 != txt:
                    p.write_text(txt2, encoding="utf-8")
                    d["applied"] = True
                    d["applied_at"] = datetime.now().isoformat(timespec="seconds")
                    applied += 1
            except Exception:
                failed += 1
        else:
            # placeholder / прочее — только отмечаем (правку делает LLM-агент вручную)
            out.append(line)
            continue
        out.append(json.dumps(d, ensure_ascii=False))
    DRAFTS_FILE.write_text("\n".join(out) + "\n", encoding="utf-8")
    return applied, failed


def main() -> int:
    ap = argparse.ArgumentParser(description="Контент-аудит сайтов")
    ap.add_argument("--check", action="store_true", help="только отчёт (по умолчанию)")
    ap.add_argument("--apply", action="store_true", help="применить безопасные правки")
    ap.add_argument("--sites", default="", help="список сайтов через запятую (по умолчанию все)")
    ap.add_argument("--json", action="store_true", help="вывод JSON")
    args = ap.parse_args()

    touch_heartbeat()

    if args.sites:
        sites = [s.strip() for s in args.sites.split(",") if s.strip()]
    else:
        sites = ["5mb2", "ai"]

    all_issues: List[Dict] = []
    for site in sites:
        all_issues.extend(audit_site(site))

    new = save_drafts(all_issues)

    if args.apply:
        applied, failed = apply_drafts()
    else:
        applied, failed = 0, 0

    if args.json:
        print(json.dumps({
            "ok": True, "sites": sites, "issues": len(all_issues),
            "new_drafts": new, "applied": applied, "failed": failed,
            "drafts_file": str(DRAFTS_FILE),
        }, ensure_ascii=False))
        return 0

    print(f"Контент-аудит ({', '.join(sites)}): найдено проблем — {len(all_issues)}")
    for it in all_issues[:40]:
        print(f"  [{it.get('severity','?')}] {it.get('site')} {it.get('path')} — {it.get('suggestion')}")
    if new:
        print(f"Новых черновиков: {new}")
    if applied or failed:
        print(f"Применено: {applied}, ошибок: {failed}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
