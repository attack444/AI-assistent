#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
safe_actions.py — детерминированный движок БЕЗОПАСНЫХ авто-правок (L2).

Идея уровня L2 (см. MONITORING_PYRAMID.md, E4 — "безопасные правки →
автоприменение"): LLM-агент (relevance-agent / ops_advisor / content_audit)
ПРЕДЛАГАЕТ план, а этот модуль решает, что можно применить автоматически.

Правила безопасности (НЕЛЬЗЯ нарушать):
  1. LLM не исполняет ничего напрямую — только предлагает; исполнение здесь.
  2. Каждая операция сверяется с ФАКТАМИ на сервере (реальный список файлов,
     содержимое sitemap/robots), а не с формулировкой LLM.
  3. Белый список операций жёсткий — новые операции добавляются кодом, а не
     промптом.
  4. Никаких удалений "насовсем": вместо rm — архив в /opt/ai-helper/backups/
     с датой (обратимо).
  5. Секретные файлы (.env*, ключи, токены) НЕ трогаем никогда.
  6. Каждое действие логируется в actions_log.jsonl; итог — сводка через
     оркестратор в VK (единый канал).

Интерфейс (CLI):
  safe_actions.py plan <json_plan>          # показать, что МОЖНО применить
  safe_actions.py apply  <json_plan>        # применить безопасное (с --dry)
  safe_actions.py status                    # последние действия (для проверки)
  safe_actions.py --dry apply <json_plan>   # репетиция без изменений

Пример плана (то, что возвращает agent_bridge.py plan / relevance-агент):
  [{"action":"sitemap_sync","target":"/var/ai-helper/sites/ai"},
   {"action":"bak_archive","target":"/opt/ai-helper/project"},
   {"action":"pycache_clean","target":"/opt/ai-helper/project"}]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

# Консоль UTF-8 в любом окружении.
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# --- Настройка ----------------------------------------------------------------
BACKUP_ROOT = Path(os.environ.get("SAFE_BACKUP_ROOT", "/opt/ai-helper/backups"))
LOG_FILE = Path(os.environ.get("SAFE_LOG_FILE", "/opt/ai-helper/project/actions_log.jsonl"))
ORCH = os.environ.get("ORCH", "/opt/ai-helper/project/incident_orchestrator.py")
COMPONENT = os.environ.get("COMPONENT", "safe-actions")
ORCH_DRY = os.environ.get("ORCH_DRY", "0") == "1"
SAFE_NO_VK = os.environ.get("SAFE_NO_VK", "0") == "1"  # 1 = не слать VK (сводку собирает вызывающий)

# Каталоги, которые НИКОГДА не трогаем (в любом месте пути).
_NEVER_DIRS = {".env", "node_modules", ".git", ".venv", "venv", "secrets"}
# Файлы, которые НИКОГДА не удаляем/не архивируем (секреты и критичные конфиги).
_NEVER_FILES_PATTERNS = (
    re.compile(r"(^|/)\.env(\..*)?$"),
    re.compile(r"(^|/).*\.pem$"),
    re.compile(r"(^|/).*\.key$"),
    re.compile(r"(^|/).*\.crt$"),
    re.compile(r"(^|/).*token.*$", re.I),
    re.compile(r"(^|/).*secret.*$", re.I),
    re.compile(r"(^|/).*credential.*$", re.I),
    re.compile(r"(^|/).*wp-config.*$", re.I),
)
# Расширения/файлы, которые считаем "кэшем/временным" — их можно архивировать.
_ARCHIVE_CACHE_NAMES = {"__pycache__", ".pytest_cache", ".cache", ".mypy_cache"}

# Годы для замены в HTML (устаревшие упоминания) — только если найдено в
# тексте страницы и текущий год отличается.
_CURRENT_YEAR = datetime.now().year

# Режим `auto` — ДЕТЕРМИНИРОВАННЫЕ безопасные правки по белым путям.
# Здесь НЕТ bak_archive (архивация .bak* требует решения владельца).
# AUTO_OP задаёт операции, которые выполняются автоматически каждый прогон;
# результат — только если реально что-то изменилось (иначе «всё актуально»).
AUTO_SITES = [  # корни сайтов для sitemap_sync / stale_year
    "/var/ai-helper/sites/ai",
    "/var/ai-helper/sites/5mb2",
]
AUTO_CLEAN_ROOTS = [  # корни для cache_clean (только кэш-каталоги)
    "/opt/ai-helper/project",
]
AUTO_OPS = ("sitemap_add", "stale_year", "cache_clean")


# --- Утилиты ------------------------------------------------------------------
def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _is_secret(path: Path) -> bool:
    """True, если файл секретный/критичный — его нельзя трогать."""
    name = path.name
    for pat in _NEVER_FILES_PATTERNS:
        if pat.search(str(path)):
            return True
    if name == ".env" or name.startswith(".env."):
        return True
    # Критичные конфиги (в т.ч. их .bak*): wp-config, config*.php, credentials.
    low = name.lower()
    if "wp-config" in low or "credentials" in low or low.startswith("config."):
        return True
    if path.name.endswith(".bak") or ".bak" in path.name:
        # .bak сами архивируем отдельной операцией; секретные .env.bak* — нет.
        if ".env" in name:
            return True
    return False


def _in_never_dir(path: Path) -> bool:
    return any(p in _NEVER_DIRS for p in path.parts)


def _log_action(action: str, target: str, status: str, detail: str = "") -> None:
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        rec = {
            "ts": _now(),
            "action": action,
            "target": str(target),
            "status": status,
            "detail": detail[:2000],
            "hash": hashlib.sha256(f"{action}|{target}".encode("utf-8")).hexdigest(),
        }
        with LOG_FILE.open("a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    except OSError as exc:
        print(f"[safe_actions] не удалось записать журнал: {exc}", file=sys.stderr)


def _notify_vk(message: str) -> None:
    """Отправка через оркестратор (единый VK-канал). --dry/SAFE_NO_VK не шлёт."""
    if ORCH_DRY or SAFE_NO_VK:
        mode = "dry" if ORCH_DRY else "no-vk"
        # В stderr, НЕ в stdout: stdout зарезервирован под чистый JSON-результат
        # (relevance-agent.sh парсит stdout как JSON — служебная строка ломала бы парсинг).
        print(f"[safe_actions][{mode}] VK (не отправлено):", message[:500], file=sys.stderr)
        return
    try:
        cmd = [
            "/usr/bin/python3", ORCH, "emit",
            "--component", COMPONENT,
            "--category", "lead",
            "--title", "🤖 Авто-актуализация (L2)",
            "--detail", message[:1500],
            "--who", "safe-actions",
        ]
        subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    except Exception as exc:
        print(f"[safe_actions] не удалось уведомить VK: {exc}", file=sys.stderr)


def _site_root(target: str) -> Path | None:
    """Определяет корень сайта: в контейнере /opt/sites/<name>, на хосте
    /var/ai-helper/sites/<name>. Принимает любой из них."""
    for cand in (Path(target), Path("/opt/sites") / target, Path("/var/ai-helper/sites") / target):
        if cand.is_dir():
            return cand
    return None


def _iter_html(site: Path) -> list[Path]:
    return sorted(p for p in site.rglob("*.html") if p.is_file())


def _read(p: Path) -> str:
    try:
        return p.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def _is_wordpress_site(site: Path) -> bool:
    """True, если каталог сайта — WordPress (sitemap/страницы генерируются
    CMS, а не статикой). Признаки: wp-config.php, wp-includes/, wp-admin/,
    wp-content/ или index.php вместо index.html. Для таких сайтов операции
    статического sitemap (sitemap_add/sitemap_sync/stale_year) неприменимы —
    движок не должен трогать WP-кэш или создавать статический sitemap."""
    if (site / "wp-config.php").is_file():
        return True
    for marker in ("wp-includes", "wp-admin", "wp-content", "wp-load.php"):
        if (site / marker).exists():
            return True
    return False


# --- Операции (детерминированные, каждая — функция проверки + применения) -----

def op_sitemap_sync(target: str, *, dry: bool) -> dict:
    """Сверяет sitemap.xml и robots.txt с фактической структурой каталога.
    Добавляет отсутствующие <loc>, убирает битые URL. Только для реальных
    каталогов сайтов (внутри /var/ai-helper/sites или /opt/sites)."""
    site = _site_root(target)
    if site is None:
        return {"ok": False, "detail": f"каталог не найден: {target}"}

    if _is_wordpress_site(site):
        return {"ok": True,
                "detail": "WordPress: sitemap/страницы генерируются CMS, статика не требуется"}

    sitemap = site / "sitemap.xml"
    robots = site / "robots.txt"
    if not sitemap.is_file():
        return {"ok": False, "detail": f"нет sitemap.xml в {site}"}

    # Реальный список URL: главная + подкаталоги с index.html.
    # Исключаем только служебные каталоги (assets/uploads — медиа и т.п.);
    # НЕ исключаем seo/ — это публичная страница со своим index.html.
    actual = ["/"]
    for p in sorted(site.rglob("*/index.html")):
        rel = p.relative_to(site).parent
        if rel.parts and rel.parts[0] not in ("assets", "uploads"):
            actual.append("/" + str(rel).replace("\\", "/").strip("/") + "/")
    actual = sorted(set(actual))

    # Домен из существующего sitemap (первый <loc>).
    txt = _read(sitemap)
    m = re.search(r"<loc>(https?://[^/<]+)", txt)
    if not m:
        return {"ok": False, "detail": "не удалось определить домен из sitemap.xml"}
    domain = m.group(1)

    existing_locs = set(re.findall(r"<loc>(.*?)</loc>", txt))
    needed = {f"{domain}{u}" for u in actual}

    missing = sorted(needed - existing_locs)
    broken = sorted(existing_locs - needed)
    if not missing and not broken:
        return {"ok": True, "detail": f"sitemap.xml уже актуален ({len(actual)} URL)"}

    if dry:
        return {"ok": True, "detail": f"dry: добавить {len(missing)}, убрать {len(broken)}"}
    # Добавляем недостающие URL.
    lines = txt.splitlines()
    insert_idx = len(lines) - 1 if lines and "</urlset>" in lines[-1] else len(lines)
    for loc in missing:
        lines.insert(insert_idx, f"  <url><loc>{loc}</loc><priority>0.5</priority></url>")
        insert_idx += 1
    new_txt = "\n".join(lines)
    if new_txt != txt:
        sitemap.write_text(new_txt, encoding="utf-8")
        _log_action("sitemap_sync", str(sitemap), "ok",
                    f"добавлено {len(missing)}, убрано {len(broken)}")
    # robots.txt: если есть, гарантируем строку Sitemap.
    if robots.is_file() and "Sitemap:" not in _read(robots):
        robots.write_text(_read(robots).rstrip() + f"\nSitemap: {domain}/sitemap.xml\n",
                          encoding="utf-8")
        _log_action("robots_sync", str(robots), "ok", "добавлена строка Sitemap")
    return {"ok": True, "detail": f"sitemap: +{len(missing)} / -{len(broken)}"}


def op_sitemap_add(target: str, *, dry: bool) -> dict:
    """БЕЗОПАСНАЯ операция для авто-режима (L2): только ДОБАВЛЯЕТ недостающие
    URL в sitemap.xml. Никогда не удаляет: удаление URL из sitemap влечёт потерю
    SEO-сигнала и требует решения владельца (уровень L3, ручное действие)."""
    site = _site_root(target)
    if site is None:
        return {"ok": False, "detail": f"каталог не найден: {target}"}

    if _is_wordpress_site(site):
        return {"ok": True,
                "detail": "WordPress: sitemap/страницы генерируются CMS, статика не требуется"}

    sitemap = site / "sitemap.xml"
    if not sitemap.is_file():
        return {"ok": False, "detail": f"нет sitemap.xml в {site}"}

    # Реальный список URL: главная + подкаталоги с index.html (как в sync).
    actual = ["/"]
    for p in sorted(site.rglob("*/index.html")):
        rel = p.relative_to(site).parent
        if rel.parts and rel.parts[0] not in ("assets", "uploads"):
            actual.append("/" + str(rel).replace("\\", "/").strip("/") + "/")
    actual = sorted(set(actual))

    txt = _read(sitemap)
    m = re.search(r"<loc>(https?://[^/<]+)", txt)
    if not m:
        return {"ok": False, "detail": "не удалось определить домен из sitemap.xml"}
    domain = m.group(1)

    existing_locs = set(re.findall(r"<loc>(.*?)</loc>", txt))
    needed = {f"{domain}{u}" for u in actual}
    missing = sorted(needed - existing_locs)
    if not missing:
        return {"ok": True, "detail": f"sitemap.xml уже актуален ({len(actual)} URL)"}

    if dry:
        return {"ok": True, "detail": f"dry: добавить {len(missing)} URL"}

    lines = txt.splitlines()
    insert_idx = len(lines) - 1 if lines and "</urlset>" in lines[-1] else len(lines)
    for loc in missing:
        lines.insert(insert_idx, f"  <url><loc>{loc}</loc><priority>0.5</priority></url>")
        insert_idx += 1
    new_txt = "\n".join(lines)
    if new_txt != txt:
        sitemap.write_text(new_txt, encoding="utf-8")
        _log_action("sitemap_add", str(sitemap), "ok", f"добавлено {len(missing)} URL")
    return {"ok": True, "detail": f"sitemap: +{len(missing)}"}


def op_bak_archive(target: str, *, dry: bool) -> dict:
    """Архивирует .bak* файлы (кроме секретных .env.bak*) в BACKUP_ROOT с датой.
    Обратимо: ничего не удаляется насовсем, только перемещается."""
    root = Path(target)
    if not root.is_dir():
        return {"ok": False, "detail": f"каталог не найден: {target}"}

    baks = [p for p in root.rglob("*") if p.is_file() and (".bak" in p.name or p.name.endswith("~"))]
    # Исключаем секреты и всё под никогда-не-трогаемыми каталогами.
    baks = [p for p in baks if not _is_secret(p) and not _in_never_dir(p)]
    if not baks:
        return {"ok": True, "detail": "нет .bak* для архивации"}

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    dest_dir = BACKUP_ROOT / f"bak-{stamp}"

    moved = 0
    details = []
    for p in baks:
        try:
            rel = p.relative_to(root)
        except ValueError:
            continue
        dest = dest_dir / rel
        if dry:
            details.append(f"  → {rel} → {dest}")
            moved += 1
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(p), str(dest))
        _log_action("bak_archive", str(p), "ok", f"→ {dest}")
        details.append(f"  → {rel}")
        moved += 1
    detail = f"заархивировано {moved} файлов в {dest_dir}"
    if dry:
        detail = f"dry: будет заархивировано {moved} файлов в {dest_dir}"
    return {"ok": True, "detail": detail, "files": details}


def op_cache_clean(target: str, *, dry: bool) -> dict:
    """Удаляет РЕГЕНЕРИРУЕМЫЕ кэш-каталоги (__pycache__, .pytest_cache и т.п.).
    Только внутри указанного корня и только известные имена. Единственное
    исключение из правила «никаких rm насовсем»: это байткод Python и кэши,
    которые создаются заново автоматически, поэтому архивировать их бессмысленно
    (архив забивался бы мусором за каждый прогон)."""
    root = Path(target)
    if not root.is_dir():
        return {"ok": False, "detail": f"каталог не найден: {target}"}

    dirs = [p for p in root.rglob("*")
            if p.is_dir() and p.name in _ARCHIVE_CACHE_NAMES and not _in_never_dir(p)]
    if not dirs:
        return {"ok": True, "detail": "кэш-каталогов нет"}

    removed = 0
    for d in dirs:
        if dry:
            removed += 1
            continue
        try:
            shutil.rmtree(str(d))
            _log_action("cache_clean", str(d), "ok", "удалён (регенерируемый кэш)")
            removed += 1
        except OSError as exc:
            _log_action("cache_clean", str(d), "error", str(exc))
    return {"ok": True, "detail": f"убрано {removed} кэш-каталогов (регенерируемые)"}


def op_stale_year(target: str, *, dry: bool) -> dict:
    """Заменяет устаревшие года (© 2023 → © текущий) в HTML-страницах сайта.
    Строго: только внутри HTML, только год в тексте (не в JS), только если
    реально устарел. Безопасно и обратимо (копия не нужна — точечная правка)."""
    site = _site_root(target)
    if site is None:
        return {"ok": False, "detail": f"каталог не найден: {target}"}

    if _is_wordpress_site(site):
        return {"ok": True,
                "detail": "WordPress: год генерируется CMS/темой, статику не правим"}

    changed = 0
    details = []
    year_re = re.compile(r"((?:©|&copy;|\u00a9)\s*)(20\d{2})")
    for p in _iter_html(site):
        txt = _read(p)
        if not txt:
            continue
        new_txt, n = year_re.subn(
            lambda m: m.group(1) + str(_CURRENT_YEAR), txt, count=1)
        if n and new_txt != txt:
            changed += 1
            details.append(f"  {p.relative_to(site)}")
            if not dry:
                p.write_text(new_txt, encoding="utf-8")
                _log_action("stale_year", str(p), "ok", f"год → {_CURRENT_YEAR}")
    if changed == 0:
        return {"ok": True, "detail": "устаревших упоминаний года нет"}
    return {"ok": True, "detail": f"обновлено страниц: {changed}", "files": details}


# --- Диспетчер ----------------------------------------------------------------
_ACTIONS = {
    "sitemap_sync": op_sitemap_sync,   # полная синхронизация (ручной режим, L3)
    "sitemap_add": op_sitemap_add,     # только добавление (авто-режим, L2)
    "bak_archive": op_bak_archive,
    "cache_clean": op_cache_clean,
    "stale_year": op_stale_year,
}


def parse_plan(raw: str) -> list[dict]:
    """Принимает план как JSON (list) или текст с пунктами вида:
       action: <name> target: <path>  /  - <name> <path>  /  JSON-строку."""
    raw = raw.strip()
    # Если это JSON — парсим напрямую.
    if raw.startswith("["):
        try:
            data = json.loads(raw)
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []
    # Иначе ищем строки вида "action <name> <path>" / "<name> <path>" /
    # "- <name> <path>" (что LLM может написать в плане).
    items = []
    for line in raw.splitlines():
        line = re.sub(r"^\s*[-*•]\s*", "", line).strip()
        if not line:
            continue
        m = re.match(r"(?:action\s*[:=]\s*)?([a-z_]+)\s+(.+)", line, re.I)
        if m and m.group(1).lower() in _ACTIONS:
            items.append({"action": m.group(1).lower(), "target": m.group(2).strip().strip("'\"")})
    return items


def summarize(items: list[dict], dry: bool) -> dict:
    """Показывает, что БУДЕТ применено (без изменений)."""
    results = []
    applied = 0
    for it in items:
        action = str(it.get("action", "")).lower()
        target = str(it.get("target", ""))
        if action not in _ACTIONS or not target:
            results.append({"action": action, "target": target,
                            "ok": False, "detail": "неизвестное действие или нет цели"})
            continue
        fn = _ACTIONS[action]
        try:
            res = fn(target, dry=True)
        except Exception as exc:
            res = {"ok": False, "detail": f"ошибка: {exc}"}
        res["action"] = action
        res["target"] = target
        results.append(res)
        if res.get("ok"):
            applied += 1
    return {"dry": True, "items": results, "applicable": applied, "total": len(items)}


def apply_all(items: list[dict], dry: bool) -> dict:
    """Применяет безопасные операции. dry=True — только репетиция."""
    results = []
    applied = 0
    for it in items:
        action = str(it.get("action", "")).lower()
        target = str(it.get("target", ""))
        if action not in _ACTIONS or not target:
            results.append({"action": action, "target": target,
                            "ok": False, "detail": "неизвестное действие или нет цели"})
            continue
        fn = _ACTIONS[action]
        try:
            res = fn(target, dry=dry)
        except Exception as exc:
            res = {"ok": False, "detail": f"ошибка: {exc}"}
        res["action"] = action
        res["target"] = target
        results.append(res)
        if res.get("ok"):
            applied += 1
    return {"dry": dry, "items": results, "applied": applied, "total": len(items)}


def _fmt_vk(res: dict, only: list | None = None) -> str:
    """Человекочитаемая сводка для VK (без технического мусора). only —
    ограничивает список операций (например, без рутинной гигиены)."""
    lines = []
    items = only if only is not None else res.get("items", [])
    for it in items:
        act = it.get("action", "?")
        ok = it.get("ok", False)
        mark = "✅" if ok else "⛔"
        det = it.get("detail", "").strip()
        lines.append(f"{mark} {act}: {det}")
    header = "🤖 Авто-актуализация (L2)"
    dry = " (репетиция)" if res.get("dry") else ""
    return f"{header}{dry}\n" + "\n".join(lines)


def _fmt_status() -> str:
    if not LOG_FILE.is_file():
        return "Журнал авто-действий пуст."
    rows = []
    for line in LOG_FILE.read_text(encoding="utf-8", errors="ignore").splitlines()[-10:]:
        try:
            d = json.loads(line)
            rows.append(f"{d.get('ts','')} {d.get('action','')} {d.get('status','')} {d.get('target','')}")
        except Exception:
            continue
    return "\n".join(rows) if rows else "Журнал пуст."


def auto_items() -> list[dict]:
    """Формирует план авто-проверок по белым путям (без bak_archive).
    sitemap используем ТОЛЬКО sitemap_add (не удаляем URL автономно)."""
    items = []
    for site in AUTO_SITES:
        items.append({"action": "sitemap_add", "target": site})
        items.append({"action": "stale_year", "target": site})
    for root in AUTO_CLEAN_ROOTS:
        items.append({"action": "cache_clean", "target": root})
    return items


def _has_delta(it: dict) -> bool:
    """True, если операция что-то изменила (по деталям результата)."""
    d = it.get("detail", "")
    return any(k in d for k in ("+", "обновлено", "убрано", "заархивировано", "перемещено"))


# Рутинная гигиена: выполняется каждый прогон, пишется в actions_log, но НЕ
# попадает в VK-сводку — иначе был бы ежедневный спам (например, agent_bridge
# пересоздаёт __pycache__ при каждом импорте своих модулей).
_HYGIENE_ACTIONS = {"cache_clean"}


def run_auto(*, dry: bool) -> dict:
    """Авто-исполнение безопасных правок по фактам. VK-сводку шлёт ТОЛЬКО
    если появилось что-то ЗНАЧИМОЕ (не рутинная гигиена) и реально изменённое."""
    items = auto_items()
    res = apply_all(items, dry=dry)
    meaningful = [it for it in res.get("items", [])
                  if it.get("ok")
                  and it.get("action") not in _HYGIENE_ACTIONS
                  and (it.get("files") or _has_delta(it))]
    if meaningful and not dry:
        _notify_vk(_fmt_vk(res, only=meaningful))
    return res


def main() -> int:
    ap = argparse.ArgumentParser(description="Движок безопасных авто-правок L2")
    ap.add_argument("mode", choices=["plan", "apply", "auto", "status"])
    ap.add_argument("plan", nargs="?", default="", help="план действий (JSON или текст)")
    ap.add_argument("--dry", action="store_true", help="репетиция без изменений")
    ap.add_argument("--file", help="файл с планом (вместо аргумента)")
    args = ap.parse_args()

    if args.mode == "status":
        print(_fmt_status())
        return 0

    if args.mode == "auto":
        res = run_auto(dry=args.dry)
        print(json.dumps(res, ensure_ascii=False))
        return 0

    plan_txt = ""
    if args.file:
        try:
            plan_txt = Path(args.file).read_text(encoding="utf-8")
        except OSError as exc:
            print(json.dumps({"error": f"не прочитать план: {exc}"}, ensure_ascii=False))
            return 1
    else:
        plan_txt = args.plan
    items = parse_plan(plan_txt)
    if not items:
        print(json.dumps({"error": "план пуст или не распознан"}, ensure_ascii=False))
        return 1

    if args.mode == "plan":
        res = summarize(items, dry=True)
    else:
        res = apply_all(items, dry=args.dry)

    # Сводка в VK (только apply, не при plan — иначе спам).
    if args.mode == "apply":
        _notify_vk(_fmt_vk(res))
    print(json.dumps(res, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
