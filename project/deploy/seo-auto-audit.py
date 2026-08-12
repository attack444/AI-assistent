#!/usr/bin/env python3
"""
Ежедневный SEO-аудит клиентских сайтов (public deploy pXXXX + neobrain projects).

Запуск на VPS:
  python3 project/deploy/seo-auto-audit.py
  DRY_RUN=1 — только показать, не писать отчёты

Отчёты: ~/.ai-helper/seo-reports/YYYY-MM-DD.jsonl
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import seo_automation as seo

SITES_ROOT = Path(os.environ.get("SITES_ROOT", "/opt/sites"))
META_DIR = Path(os.environ.get("PUBLIC_META_DIR", "/root/.ai-helper/public-sites"))
REPORTS_DIR = Path(os.environ.get("SEO_REPORTS_DIR", "/root/.ai-helper/seo-reports"))
DRY_RUN = os.environ.get("DRY_RUN", "").strip() in {"1", "true", "yes"}


def _public_sites() -> list[tuple[str, str]]:
    """(name, public_url) for token-scoped deploy sites."""
    out: list[tuple[str, str]] = []
    if not META_DIR.is_dir():
        return out
    for meta_file in META_DIR.glob("p*.json"):
        try:
            data = json.loads(meta_file.read_text(encoding="utf-8"))
            name = data.get("name") or meta_file.stem
            if name.startswith("p"):
                out.append((name, f"/sites/{name}/"))
        except Exception:
            continue
    return out


def main() -> int:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    day = time.strftime("%Y-%m-%d")
    report_path = REPORTS_DIR / f"{day}.jsonl"
    sites = _public_sites()
    if not sites:
        print("Нет public-сайтов для аудита (META_DIR пуст)")
        return 0

    lines: list[str] = []
    for name, url_path in sites:
        root = SITES_ROOT / name
        if not root.is_dir():
            print(f"SKIP {name}: нет папки {root}")
            continue
        base = os.environ.get("SEO_BASE_URL", "https://neobrain.ru").rstrip("/") + url_path
        audit = seo.audit_site_directory(root, base)
        entry = {"ts": time.time(), "site": name, "base_url": base, **audit}
        lines.append(json.dumps(entry, ensure_ascii=False))
        s = audit.get("summary") or {}
        print(f"{name}: страниц {s.get('total', 0)}, с проблемами {s.get('with_issues', 0)}")

        if not DRY_RUN:
            seo.write_seo_files(root, base.rstrip("/"))

    if DRY_RUN:
        print("DRY_RUN: отчёт не записан")
        return 0

    with report_path.open("a", encoding="utf-8") as f:
        for line in lines:
            f.write(line + "\n")
    print(f"Отчёт: {report_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
