"""NeoBrain Learn catalog — proxy to NeoBrain API with embedded fallback."""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from copy import deepcopy
from typing import Any, Dict, List, Optional

NEOBRAIN_URL = os.environ.get("NEOBRAIN_INTERNAL_URL", "http://127.0.0.1:8080").rstrip("/")
_TIMEOUT = float(os.environ.get("NEOBRAIN_FETCH_TIMEOUT", "4"))

# Offline / dev fallback — mirrors neobrain/scripts/seed.js (web-basics)
_FALLBACK_COURSES: List[Dict[str, Any]] = [
    {
        "slug": "web-basics",
        "title": "Веб с нуля",
        "description": "HTML, CSS, JavaScript и деплой первого сайта в Studio.",
        "level": "beginner",
        "lessons": [
            {
                "slug": "html-intro",
                "title": "Что такое HTML",
                "sortOrder": 1,
                "content": (
                    "# HTML — структура страницы\n\n"
                    "Создай простую страницу с заголовком, абзацем и ссылкой."
                ),
                "starterFiles": [
                    {
                        "path": "index.html",
                        "content": (
                            "<!DOCTYPE html>\n<html lang=\"ru\">\n<head>\n"
                            "  <meta charset=\"utf-8\">\n"
                            "  <title>Моя первая страница</title>\n</head>\n<body>\n"
                            "  <!-- Добавь h1, p и ссылку -->\n</body>\n</html>\n"
                        ),
                    }
                ],
                "checks": [
                    {"type": "file_contains", "path": "index.html", "value": "<h1"},
                    {"type": "file_contains", "path": "index.html", "value": "<p"},
                    {"type": "file_contains", "path": "index.html", "value": "<a "},
                    {"type": "file_contains", "path": "index.html", "value": "<title>"},
                ],
            },
            {
                "slug": "css-layout",
                "title": "Вёрстка и CSS",
                "sortOrder": 2,
                "content": "# CSS\n\nПодключи style.css и оформи блок .card",
                "starterFiles": [
                    {
                        "path": "index.html",
                        "content": (
                            "<!DOCTYPE html>\n<html lang=\"ru\">\n<head>\n"
                            "  <meta charset=\"utf-8\">\n  <title>Мой сайт</title>\n"
                            "</head>\n<body>\n  <main class=\"card\">\n"
                            "    <h1>Привет, мир</h1>\n  </main>\n</body>\n</html>\n"
                        ),
                    },
                    {"path": "style.css", "content": "/* стили для .card */\n"},
                ],
                "checks": [
                    {"type": "file_exists", "path": "style.css"},
                    {"type": "file_contains", "path": "index.html", "value": 'rel="stylesheet"'},
                    {"type": "file_contains", "path": "index.html", "value": "style.css"},
                    {
                        "type": "file_matches",
                        "path": "style.css",
                        "pattern": r"\.(card|color|background|margin|padding)",
                    },
                ],
            },
            {
                "slug": "js-basics",
                "title": "JavaScript основы",
                "sortOrder": 3,
                "content": "# JS\n\nКнопка и скрипт, меняющий текст.",
                "starterFiles": [
                    {
                        "path": "index.html",
                        "content": (
                            "<!DOCTYPE html>\n<html lang=\"ru\">\n<body>\n"
                            "  <p id=\"msg\">Нажми кнопку</p>\n"
                            "  <button type=\"button\" id=\"btn\">Клик</button>\n"
                            "</body>\n</html>\n"
                        ),
                    },
                    {"path": "main.js", "content": "// обработчик клика\n"},
                ],
                "checks": [
                    {"type": "file_exists", "path": "main.js"},
                    {"type": "file_contains", "path": "index.html", "value": "main.js"},
                    {"type": "file_contains", "path": "index.html", "value": 'id="btn"'},
                    {
                        "type": "file_matches",
                        "path": "main.js",
                        "pattern": r"(addEventListener|onclick|querySelector)",
                    },
                ],
            },
        ],
    }
]


def _fetch_json(path: str) -> Optional[Dict[str, Any]]:
    url = f"{NEOBRAIN_URL}{path}"
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=_TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, json.JSONDecodeError, TimeoutError, OSError):
        return None


def list_courses() -> Dict[str, Any]:
    data = _fetch_json("/api/learn/courses")
    if data and data.get("ok"):
        return data
    courses = []
    for c in _FALLBACK_COURSES:
        courses.append({
            "slug": c["slug"],
            "title": c["title"],
            "description": c.get("description", ""),
            "level": c.get("level", "beginner"),
            "lessons": [
                {
                    "slug": l["slug"],
                    "title": l["title"],
                    "sortOrder": l.get("sortOrder", 0),
                }
                for l in c.get("lessons", [])
            ],
        })
    return {"ok": True, "courses": courses, "source": "fallback"}


def get_lesson(course_slug: str, lesson_slug: str) -> Dict[str, Any]:
    course_slug = (course_slug or "").strip()
    lesson_slug = (lesson_slug or "").strip()
    if not course_slug or not lesson_slug:
        return {"ok": False, "error": "Нужны course и lesson"}

    data = _fetch_json(f"/api/learn/courses/{course_slug}/lessons/{lesson_slug}")
    if data and data.get("ok") and data.get("lesson"):
        lesson = data["lesson"]
        return {
            "ok": True,
            "lesson": _normalize_lesson(lesson, course_slug),
            "source": "neobrain",
        }

    for c in _FALLBACK_COURSES:
        if c["slug"] != course_slug:
            continue
        for lesson in c.get("lessons", []):
            if lesson["slug"] == lesson_slug:
                return {
                    "ok": True,
                    "lesson": _normalize_lesson(
                        {
                            **lesson,
                            "course": {"slug": c["slug"], "title": c["title"]},
                        },
                        course_slug,
                    ),
                    "source": "fallback",
                }
    return {"ok": False, "error": "Урок не найден"}


def _normalize_lesson(raw: Dict[str, Any], course_slug: str) -> Dict[str, Any]:
    course = raw.get("course") or {}
    return {
        "slug": raw.get("slug") or "",
        "title": raw.get("title") or "",
        "content": raw.get("content") or "",
        "sortOrder": int(raw.get("sortOrder") or 0),
        "starterFiles": list(raw.get("starterFiles") or []),
        "checks": list(raw.get("checks") or []),
        "course": {
            "slug": course.get("slug") or course_slug,
            "title": course.get("title") or course_slug,
        },
    }


def lesson_starter_files(course_slug: str, lesson_slug: str) -> List[Dict[str, str]]:
    data = get_lesson(course_slug, lesson_slug)
    if not data.get("ok"):
        return []
    out: List[Dict[str, str]] = []
    for item in data["lesson"].get("starterFiles") or []:
        if not isinstance(item, dict):
            continue
        path = str(item.get("path") or "").strip()
        if not path or ".." in path.split("/"):
            continue
        out.append({"path": path, "content": str(item.get("content") or "")})
    return out


def lesson_checks(course_slug: str, lesson_slug: str) -> List[Dict[str, Any]]:
    data = get_lesson(course_slug, lesson_slug)
    if not data.get("ok"):
        return []
    return deepcopy(list(data["lesson"].get("checks") or []))
