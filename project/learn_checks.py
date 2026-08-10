"""Run automated checks for NeoBrain Learn lesson assignments."""
from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple


def _check_one(check: Dict[str, Any], files: Dict[str, str]) -> Tuple[bool, str]:
    ctype = (check.get("type") or "").strip()
    path = (check.get("path") or "").strip().lstrip("/")
    hint = check.get("hint") or check.get("message") or ""

    if ctype == "file_exists":
        ok = path in files
        return ok, hint or (f"Файл {path} найден" if ok else f"Нужен файл {path}")

    content = files.get(path, "")
    if path not in files:
        return False, hint or f"Файл {path} не найден в проекте"

    if ctype == "file_contains":
        needle = str(check.get("value") or "")
        if not needle:
            return False, "Пустая проверка"
        ok = needle in content
        return ok, hint or (
            f"В {path} есть «{needle}»" if ok else f"В {path} добавь: {needle}"
        )

    if ctype == "file_matches":
        pattern = str(check.get("pattern") or check.get("value") or "")
        if not pattern:
            return False, "Пустой шаблон проверки"
        try:
            ok = bool(re.search(pattern, content, re.IGNORECASE | re.MULTILINE))
        except re.error as exc:
            return False, f"Ошибка regex: {exc}"
        return ok, hint or (
            f"В {path} найдено по шаблону" if ok else f"В {path} не хватает нужного кода"
        )

    if ctype == "file_not_contains":
        needle = str(check.get("value") or "")
        ok = needle not in content
        return ok, hint or f"В {path} не должно быть «{needle}»"

    return False, f"Неизвестный тип проверки: {ctype}"


def run_checks(checks: List[Dict[str, Any]], files: Dict[str, str]) -> Dict[str, Any]:
    results: List[Dict[str, Any]] = []
    passed = True
    for i, check in enumerate(checks or []):
        if not isinstance(check, dict):
            continue
        ok, message = _check_one(check, files)
        results.append({
            "index": i,
            "type": check.get("type"),
            "path": check.get("path"),
            "ok": ok,
            "message": message,
        })
        if not ok:
            passed = False
    return {"ok": True, "passed": passed, "results": results, "total": len(results)}
