#!/usr/bin/env python3
"""audit-buttons.py — находит кнопки в HTML без обработчиков в JS.

Проверяет:
  1. <button id="X"> / <input id="X"> — есть ли X в каком-нибудь JS-файле
  2. <button class="Y"> без id — есть ли .Y в querySelector/querySelectorAll
  3. <a href="#"> / href="" — пустые ссылки

Использование:
  python3 audit-buttons.py              # обычный режим
  python3 audit-buttons.py --strict     # exit 1 также при warning
  python3 audit-buttons.py --json       # machine-readable для CI

Pre-commit: добавить в .git/hooks/pre-commit:
  python3 neobrain/scripts/audit-buttons.py || exit 1
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]  # neobrain/scripts -> neobrain -> /opt/ai-helper
VIEWS = ROOT / "neobrain" / "services" / "web" / "src" / "views"
JS_DIR = ROOT / "neobrain" / "services" / "web" / "src" / "public"

BTN_RE = re.compile(r"<(?:button|input)\b([^>]*)>", re.IGNORECASE)
A_RE = re.compile(r"<a\b([^>]*)>", re.IGNORECASE)
ID_ATTR = re.compile(r'\bid="([^"]+)"')
CLASS_ATTR = re.compile(r'\bclass="([^"]+)"')
HREF_ATTR = re.compile(r'\bhref="([^"]+)"')
TYPE_ATTR = re.compile(r'\btype="([^"]+)"')
ONCLICK = re.compile(r"\bonclick=")

BYID_RE = re.compile(r'(?:getElementById|byId)\(\s*["\x27]([^"\x27]+)["\x27]')
DOLLAR_RE = re.compile(r'(?:^|[^a-zA-Z0-9_])\$\(\s*["\x27]([^"\x27]+)["\x27]')
QS_ID_RE = re.compile(r'querySelector(?:All)?\(\s*["\x27]#([^"\x27\s,\[]+)')
QS_CLASS_RE = re.compile(r'querySelector(?:All)?\(\s*["\x27]\.([^"\x27\s,\[]+)')


def load_js_corpus():
    parts = []
    for js in JS_DIR.rglob("*.js"):
        if js.name.endswith(".bak") or "node_modules" in str(js):
            continue
        try:
            parts.append(js.read_text(encoding="utf-8", errors="ignore"))
        except Exception:
            continue
    return "\n".join(parts)


def collect_js_ids_and_classes(js_text):
    ids = set()
    classes = set()
    for m in BYID_RE.finditer(js_text):
        ids.add(m.group(1))
    for m in DOLLAR_RE.finditer(js_text):
        ids.add(m.group(1))
    for m in QS_ID_RE.finditer(js_text):
        ids.add(m.group(1))
    for m in QS_CLASS_RE.finditer(js_text):
        classes.add(m.group(1))
    return ids, classes


def has_direct_listener(js_text, identifier):
    if not identifier.isidentifier():
        return False
    pat = re.compile(
        r"\b" + re.escape(identifier) + r"\s*\.\s*(?:addEventListener|onclick|onchange|onsubmit|oninput)\b"
    )
    return pat.search(js_text) is not None


def scan():
    js_text = load_js_corpus()
    js_ids, js_classes = collect_js_ids_and_classes(js_text)

    critical = []
    warning = []
    info = []

    for ejs in sorted(VIEWS.rglob("*.ejs")):
        if ejs.name.endswith(".bak"):
            continue
        try:
            content = ejs.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        rel = ejs.relative_to(ROOT)

        # Собираем inline <script>...</script> из этого же EJS — они считаются
        # JS-обработчиками (id/классы могут использоваться прямо здесь).
        inline_js_parts = re.findall(r"<script\b[^>]*>([\s\S]*?)</script>", content, re.IGNORECASE)
        inline_js = "\n".join(inline_js_parts)
        local_ids, local_classes = collect_js_ids_and_classes(inline_js)

        for m in BTN_RE.finditer(content):
            attrs = m.group(1)
            line = content[: m.start()].count("\n") + 1

            if ONCLICK.search(attrs):
                continue
            type_m = TYPE_ATTR.search(attrs)
            input_type = type_m.group(1).lower() if type_m else ""

            # <input> — это НЕ кнопка, если type не submit/button/reset
            if "<input" in m.group(0).lower() and input_type not in ("submit", "button", "reset"):
                continue
            if input_type == "submit":
                continue

            id_m = ID_ATTR.search(attrs)
            if id_m:
                id_val = id_m.group(1)
                if "${" in id_val or "<%" in id_val:
                    continue
                if id_val in js_ids or id_val in local_ids:
                    continue
                if has_direct_listener(js_text, id_val):
                    continue
                if has_direct_listener(inline_js, id_val):
                    continue
                critical.append(
                    {"file": str(rel), "line": line, "type": "button-id", "id": id_val, "snippet": m.group(0)[:120]}
                )
                continue

            class_m = CLASS_ATTR.search(attrs)
            if class_m:
                cls = class_m.group(1)
                if "${" in cls or "<%" in cls:
                    continue
                classes = [c for c in cls.split() if c]
                if any(c in js_classes for c in classes):
                    continue
                if any(c in local_classes for c in classes):
                    continue
                warning.append(
                    {"file": str(rel), "line": line, "type": "button-class", "classes": cls, "snippet": m.group(0)[:120]}
                )

        for m in A_RE.finditer(content):
            attrs = m.group(1)
            href_m = HREF_ATTR.search(attrs)
            if not href_m:
                continue
            href = href_m.group(1)
            if href in ("#", "", "javascript:void(0)", "javascript:;"):
                line = content[: m.start()].count("\n") + 1
                info.append({"file": str(rel), "line": line, "type": "empty-link", "href": href})

    return critical, warning, info


def main():
    args = sys.argv[1:]
    strict = "--strict" in args
    as_json = "--json" in args

    critical, warning, info = scan()

    if as_json:
        print(json.dumps({"critical": critical, "warning": warning, "info": info}, ensure_ascii=False, indent=2))
        return 1 if (critical or (strict and warning)) else 0

    if critical:
        print(f"\nCRITICAL: {len(critical)} кнопок без обработчиков")
        for c in critical:
            print(f"   {c['file']}:{c['line']}  id=\"{c['id']}\"")
            print(f"     {c['snippet']}")
    if warning:
        print(f"\nWARNING: {len(warning)} кнопок с классами без явных обработчиков")
        print("   (могут быть обработаны делегированием — проверь вручную)")
        for w in warning[:20]:
            print(f"   {w['file']}:{w['line']}  class=\"{w['classes']}\"")
        if len(warning) > 20:
            print(f"   ... и ещё {len(warning) - 20}")
    if info:
        print(f"\nINFO: {len(info)} ссылок с пустым href")
        for i in info[:10]:
            print(f"   {i['file']}:{i['line']}  href=\"{i['href']}\"")

    if not (critical or warning or info):
        print("OK: всё чисто — у каждой кнопки есть обработчик")

    return 1 if (critical or (strict and warning)) else 0


if __name__ == "__main__":
    sys.exit(main())
