#!/usr/bin/env python3
"""audit-all.py — единый аудит проекта.

Проверки:
  1. buttons   — <button id> без обработчика в JS (см. audit-buttons.py)
  2. routes    — <a href="/neobrain/X"> → есть ли router.get("/X")?
                 res.render("neobrain/X") → есть ли views/neobrain/X.ejs?
  3. static    — <script src="/static/X">, <img src="/static/X"> → файл существует?
  4. duplicate — два id="X" на одной EJS-странице
  5. env       — process.env.X без дефолта → есть ли X в .env / .env.example?

Использование:
  python3 audit-all.py                    # все проверки
  python3 audit-all.py --check=routes     # только одна
  python3 audit-all.py --check=buttons,routes,env  # несколько
  python3 audit-all.py --json             # machine-readable
  python3 audit-all.py --strict           # exit 1 на warnings
"""
import json
import os
import pathlib
import re
import sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parents[2]
WEB = ROOT / "neobrain" / "services" / "web" / "src"
VIEWS = WEB / "views"
PUBLIC = WEB / "public"
ROUTES = WEB / "routes"
ENV_FILES = [
    ROOT / "neobrain" / ".env",
    ROOT / "neobrain" / ".env.example",
    ROOT / "project" / ".env",
    ROOT / "project" / ".env.example",
]

# ============== 1. buttons ==============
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
SRC_ATTR = re.compile(r'\bsrc="([^"]+)"')


def _load_js_corpus(js_dir):
    parts = []
    for js in js_dir.rglob("*.js"):
        if js.name.endswith(".bak") or "node_modules" in str(js):
            continue
        try:
            parts.append(js.read_text(encoding="utf-8", errors="ignore"))
        except Exception:
            continue
    return "\n".join(parts)


def _collect_ids_classes(js_text):
    ids, classes = set(), set()
    for m in BYID_RE.finditer(js_text): ids.add(m.group(1))
    for m in DOLLAR_RE.finditer(js_text): ids.add(m.group(1))
    for m in QS_ID_RE.finditer(js_text): ids.add(m.group(1))
    for m in QS_CLASS_RE.finditer(js_text): classes.add(m.group(1))
    return ids, classes


def _has_direct_listener(js_text, ident):
    if not ident.isidentifier(): return False
    pat = re.compile(r"\b" + re.escape(ident) + r"\s*\.\s*(?:addEventListener|onclick|onchange|onsubmit|oninput)\b")
    return pat.search(js_text) is not None


def check_buttons():
    js_text = _load_js_corpus(PUBLIC)
    js_ids, js_classes = _collect_ids_classes(js_text)
    critical, warning = [], []

    for ejs in sorted(VIEWS.rglob("*.ejs")):
        if ejs.name.endswith(".bak"): continue
        content = ejs.read_text(encoding="utf-8", errors="ignore")
        rel = str(ejs.relative_to(ROOT))

        inline_js = "\n".join(re.findall(r"<script\b[^>]*>([\s\S]*?)</script>", content, re.IGNORECASE))
        local_ids, local_classes = _collect_ids_classes(inline_js)

        for m in BTN_RE.finditer(content):
            attrs = m.group(1)
            line = content[: m.start()].count("\n") + 1
            if ONCLICK.search(attrs): continue
            type_m = TYPE_ATTR.search(attrs)
            itype = type_m.group(1).lower() if type_m else ""
            if "<input" in m.group(0).lower() and itype not in ("submit", "button", "reset"):
                continue
            if itype == "submit": continue

            id_m = ID_ATTR.search(attrs)
            if id_m:
                idv = id_m.group(1)
                if "${" in idv or "<%" in idv: continue
                if idv in js_ids or idv in local_ids: continue
                if _has_direct_listener(js_text, idv) or _has_direct_listener(inline_js, idv): continue
                critical.append({"check": "buttons", "severity": "critical",
                                 "file": rel, "line": line, "id": idv})
                continue
            class_m = CLASS_ATTR.search(attrs)
            if class_m:
                cls = class_m.group(1)
                if "${" in cls or "<%" in cls: continue
                cs = [c for c in cls.split() if c]
                if any(c in js_classes or c in local_classes for c in cs): continue
                warning.append({"check": "buttons", "severity": "warning",
                                "file": rel, "line": line, "classes": cls})
    return critical, warning


# ============== 2. routes ==============
LINK_NE0BRAIN = re.compile(r'href="(/neobrain/[^"#?]+)"')
RENDER_RE = re.compile(r'res\.render\(\s*["\x27]([^"\x27]+)["\x27]')
# Все роутеры: router (старый), pages (SSR), api (REST). Все методы.
# Примеры: router.get("/x"), pages.get("/x"), api.post("/x").
ROUTE_GET = re.compile(
    r'(?:router|pages|api)\.(?:get|post|put|delete|patch|all)\(\s*["\x27]([^"\x27]+)["\x27]'
)


def _route_to_regex(route):
    # re.escape в Python 3.7+ НЕ экранирует ":", поэтому "\:slug" не сработает.
    # Используем re.sub: любой ":xxx" → [^/]+ (один сегмент URL без слэша).
    r = re.escape(route)
    r = re.sub(r":[a-zA-Z][a-zA-Z0-9_]*", "[^/]+", r)
    return re.compile("^" + r + "/?$")


def check_routes():
    critical, warning = [], []
    # Собираем существующие routes из routes/*.js
    routes_regex = []
    # routes/*.js + app.js (там тоже бывают app.get/router.get)
    route_sources = list(ROUTES.rglob("*.js"))
    app_js = WEB / "app.js"
    if app_js.exists():
        route_sources.append(app_js)
    for rj in route_sources:
        content = rj.read_text(encoding="utf-8", errors="ignore")
        for m in ROUTE_GET.finditer(content):
            routes_regex.append(_route_to_regex(m.group(1)))

    # Проверяем все views (кроме админских с относительными ссылками)
    for ejs in sorted(VIEWS.rglob("neobrain/*.ejs")):
        if ejs.name.endswith(".bak"): continue
        content = ejs.read_text(encoding="utf-8", errors="ignore")
        rel = str(ejs.relative_to(ROOT))
        for m in LINK_NE0BRAIN.finditer(content):
            path = m.group(1)
            if "<%" in path or "${" in path: continue
            # Роутер маунтится на /neobrain, поэтому в routes путь без префикса.
            # Пробуем два варианта: с префиксом (если app.get("/neobrain/chat"))
            # и без префикса (router.get("/chat")).
            path_noprefix = path[len("/neobrain"):] or "/"
            ok = any(r.match(path) for r in routes_regex) or any(r.match(path_noprefix) for r in routes_regex)
            if not ok:
                line = content[: m.start()].count("\n") + 1
                critical.append({"check": "routes", "severity": "critical",
                                 "file": rel, "line": line, "path": path})

    # Проверяем res.render → views/{path}.ejs
    for rj in ROUTES.rglob("*.js"):
        content = rj.read_text(encoding="utf-8", errors="ignore")
        rel = str(rj.relative_to(ROOT))
        for m in RENDER_RE.finditer(content):
            tpl = m.group(1)
            if "${" in tpl or "<%" in tpl: continue
            tpl_file = VIEWS / (tpl + ".ejs")
            if not tpl_file.exists():
                line = content[: m.start()].count("\n") + 1
                critical.append({"check": "routes", "severity": "critical",
                                 "file": rel, "line": line, "template": tpl})
    return critical, warning


# ============== 3. static ==============
def check_static():
    critical, warning = [], []
    for ejs in sorted(VIEWS.rglob("*.ejs")):
        if ejs.name.endswith(".bak"): continue
        content = ejs.read_text(encoding="utf-8", errors="ignore")
        rel = str(ejs.relative_to(ROOT))
        for m in SRC_ATTR.finditer(content):
            src = m.group(1)
            if not src.startswith("/static/"): continue
            if "${" in src or "<%" in src: continue
            # /static/neobrain/js/X.js?v=23 → neobrain/js/X.js
            path = src[len("/static/"):].split("?")[0]
            if not path: continue
            # PUBLIC/neobrain/js/X.js
            f = PUBLIC / path
            if not f.exists():
                line = content[: m.start()].count("\n") + 1
                critical.append({"check": "static", "severity": "critical",
                                 "file": rel, "line": line, "src": src})
    return critical, warning


# ============== 4. duplicate ids ==============
def check_duplicate_ids():
    critical, warning = [], []
    for ejs in sorted(VIEWS.rglob("*.ejs")):
        if ejs.name.endswith(".bak"): continue
        content = ejs.read_text(encoding="utf-8", errors="ignore")
        rel = str(ejs.relative_to(ROOT))
        seen = defaultdict(list)
        for m in re.finditer(r'\bid="([^"]+)"', content):
            idv = m.group(1)
            if "${" in idv or "<%" in idv: continue
            line = content[: m.start()].count("\n") + 1
            seen[idv].append(line)
        for idv, lines in seen.items():
            if len(lines) > 1:
                critical.append({"check": "duplicate", "severity": "critical",
                                 "file": rel, "id": idv, "lines": lines})
    return critical, warning


# ============== 5. env ==============
ENV_USE = re.compile(r'process\.env\.([A-Z_][A-Z0-9_]*)')
ENV_WITH_DEFAULT = re.compile(r'process\.env\.([A-Z_][A-Z0-9_]*)\s*(?:\|\||\?\?|\?\s*\.|===|!==|==|!=)')


def check_env():
    critical, warning = [], []
    known = set()
    for ef in ENV_FILES:
        if not ef.exists(): continue
        for line in ef.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if not line or line.startswith("#"): continue
            m = re.match(r"^([A-Z_][A-Z0-9_]*)=", line)
            if m: known.add(m.group(1))

    # Игнорируем: стандартные NODE_*, PATH, HOME и т.п.
    IGNORE = {"NODE_ENV", "PATH", "HOME", "LANG", "TZ", "PWD", "USER", "HOSTNAME", "PORT",
              "npm_config_cache", "PYTHONUNBUFFERED", "WEB_PORT", "SITES_ROOT", "UPLOADS_ROOT"}

    for js in (WEB).rglob("*.js"):
        if js.name.endswith(".bak") or "node_modules" in str(js): continue
        content = js.read_text(encoding="utf-8", errors="ignore")
        # какие есть в этом файле с дефолтом?
        with_default = {m.group(1) for m in ENV_WITH_DEFAULT.finditer(content)}
        rel = str(js.relative_to(ROOT))
        for m in ENV_USE.finditer(content):
            name = m.group(1)
            if name in IGNORE: continue
            if name in known: continue
            if name in with_default: continue
            line = content[: m.start()].count("\n") + 1
            warning.append({"check": "env", "severity": "warning",
                            "file": rel, "line": line, "var": name})
    return critical, warning


# ============== 6. require ==============
REQUIRE_RE = re.compile(r'require\(\s*["\x27](\.{1,2}/[^"\x27]+)["\x27]\s*\)')


def check_require():
    critical, warning = [], []
    for js in WEB.rglob("*.js"):
        if js.name.endswith(".bak") or "node_modules" in str(js): continue
        content = js.read_text(encoding="utf-8", errors="ignore")
        rel = str(js.relative_to(ROOT))
        for m in REQUIRE_RE.finditer(content):
            target = m.group(1)
            base = (js.parent / target).resolve()
            candidates = [base, pathlib.Path(str(base) + ".js"), pathlib.Path(str(base) + ".json"),
                          base / "index.js"]
            if not any(c.exists() for c in candidates):
                line = content[: m.start()].count("\n") + 1
                critical.append({"check": "require", "severity": "critical",
                                 "file": rel, "line": line, "target": target})
    return critical, warning


# ============== 7. db_field ==============
# Парсим schema.prisma → модели → поля
PRISMA_MODEL = re.compile(r'^model\s+(\w+)\s*\{([^}]+)\}', re.MULTILINE)
PRISMA_FIELD = re.compile(r'^\s*(\w+)\s+[A-Za-z]', re.MULTILINE)


def _load_prisma_schema():
    schema = ROOT / "neobrain" / "prisma" / "schema.prisma"
    if not schema.exists(): return {}
    content = schema.read_text(encoding="utf-8", errors="ignore")
    models = {}
    for m in PRISMA_MODEL.finditer(content):
        name = m.group(1)
        body = m.group(2)
        fields = set(PRISMA_FIELD.findall(body))
        # + служебные, которых нет в теле, но есть у всех моделей
        models[name.lower()] = fields
    return models


# prisma.<model>.<method> — для findUnique/findFirst/update/... с select/where
PRISMA_USE = re.compile(r'prisma\.(\w+)\.(?:findUnique|findFirst|findMany|update|updateMany|create|delete|deleteMany|upsert|count|aggregate|groupBy)')
# select: { field: true, ... } или select: { field1: true, field2: true }
SELECT_BLOCK = re.compile(r'select:\s*\{([^}]+)\}')
FIELD_TRUE = re.compile(r'(\w+)\s*:\s*true')


def _extract_call_body(content, start_idx):
    """Возвращает содержимое скобок prisma.model.method(...), начиная с start_idx.
    Балансирует '(' и ')'. Нужно чтобы ограничить поиск select/include
    ТОЛЬКО внутри конкретного вызова — иначе парсер цепляет select от
    следующего prisma.model.method(...) в той же функции."""
    open_idx = content.find("(", start_idx)
    if open_idx == -1: return None
    depth = 1
    i = open_idx + 1
    while i < len(content) and depth > 0:
        ch = content[i]
        if ch == "(": depth += 1
        elif ch == ")": depth -= 1
        i += 1
    if depth != 0: return None
    return content[open_idx + 1: i - 1]


def _top_level_positions(body, key):
    """Позиция первого вхождения 'key:' НА ВЕРХНЕМ УРОВНЕ (вне вложенных {}).
    Возвращает -1 если нет. Используется чтобы отличить include: { } на верхнем
    уровне от select, вложенного в include."""
    depth = 0
    i = 0
    while i < len(body):
        ch = body[i]
        if ch == "{": depth += 1
        elif ch == "}": depth -= 1
        elif depth == 0 and body[i:i+len(key)+1] == key + ":":
            # убедиться что перед key пробел/запятая/начало
            prev = body[i-1] if i > 0 else " "
            if prev in " ,\n\t{":
                return i
        i += 1
    return -1


def _extract_select_body_top(body):
    """Находит select: { ... } ТОЛЬКО на верхнем уровне body. Возвращает тело."""
    idx = _top_level_positions(body, "select")
    if idx == -1: return None
    open_idx = body.find("{", idx)
    if open_idx == -1: return None
    depth = 1
    i = open_idx + 1
    while i < len(body) and depth > 0:
        if body[i] == "{": depth += 1
        elif body[i] == "}": depth -= 1
        i += 1
    if depth != 0: return None
    return body[open_idx + 1: i - 1]


def check_db_field():
    """Проверяет ЧИСТЫЙ select: { X: true, Y: true } БЕЗ вложенных { }.

    ВАЖНО: select должен быть ВНУТРИ того же вызова prisma.model.method(...),
    иначе легко поймать select от следующего вызова в той же функции.

    include: { relation: { select: { ... } } } — пропускается: поля принадлежат relation.
    """
    critical, warning = [], []
    models = _load_prisma_schema()
    if not models: return critical, warning

    for js in WEB.rglob("*.js"):
        if js.name.endswith(".bak") or "node_modules" in str(js): continue
        content = js.read_text(encoding="utf-8", errors="ignore")
        rel = str(js.relative_to(ROOT))

        for m in PRISMA_USE.finditer(content):
            model = m.group(1).lower()
            if model not in models: continue
            model_fields = models[model]

            # 1) Ограничиваем поиск телом ТЕКУЩЕГО вызова prisma.model.method(...)
            call_body = _extract_call_body(content, m.end())
            if call_body is None: continue

            # 2) На верхнем уровне body: если include: раньше select: — пропуск
            inc_top = _top_level_positions(call_body, "include")
            sel_top = _top_level_positions(call_body, "select")
            if inc_top != -1 and (sel_top == -1 or inc_top < sel_top):
                continue  # relation/include — пропускаем
            if sel_top == -1:
                continue  # нет select — нечего проверять

            # 3) Тело select на верхнем уровне
            body = _extract_select_body_top(call_body)
            if body is None: continue
            # 4) Вложенный { внутри тела → сложный select, пропуск
            if "{" in body: continue

            # 5) Чистый select — проверяем поля
            fields = FIELD_TRUE.findall(body)
            line = content[: m.start()].count("\n") + 1
            for f in fields:
                if f not in model_fields:
                    critical.append({"check": "db_field", "severity": "critical",
                                     "file": rel, "line": line, "model": m.group(1), "field": f})
    return critical, warning


CHECKS = {
    "buttons": check_buttons,
    "routes": check_routes,
    "static": check_static,
    "duplicate": check_duplicate_ids,
    "env": check_env,
    "require": check_require,
    "db_field": check_db_field,
}


def main():
    args = sys.argv[1:]
    as_json = "--json" in args
    strict = "--strict" in args
    only = None
    for a in args:
        if a.startswith("--check="):
            only = set(a.split("=", 1)[1].split(","))

    all_critical, all_warning = [], []
    for name, fn in CHECKS.items():
        if only and name not in only: continue
        try:
            c, w = fn()
            all_critical.extend(c)
            all_warning.extend(w)
        except Exception as e:
            print(f"⚠️  {name}: ошибка {e}", file=sys.stderr)

    if as_json:
        print(json.dumps({"critical": all_critical, "warning": all_warning}, ensure_ascii=False, indent=2))
        return 1 if (all_critical or (strict and all_warning)) else 0

    if all_critical:
        print(f"\n🔴 CRITICAL: {len(all_critical)}")
        for c in all_critical:
            extras = {k: v for k, v in c.items() if k not in ("check", "severity", "file", "line")}
            print(f"   [{c['check']}] {c['file']}:{c.get('line', '-')}  {extras}")
    if all_warning:
        print(f"\n🟡 WARNING: {len(all_warning)}")
        for w in all_warning[:30]:
            extras = {k: v for k, v in w.items() if k not in ("check", "severity", "file", "line")}
            print(f"   [{w['check']}] {w['file']}:{w.get('line', '-')}  {extras}")
        if len(all_warning) > 30:
            print(f"   ... и ещё {len(all_warning) - 30}")

    if not (all_critical or all_warning):
        print("✅ Всё чисто: аудит пройден")

    return 1 if (all_critical or (strict and all_warning)) else 0


if __name__ == "__main__":
    sys.exit(main())
