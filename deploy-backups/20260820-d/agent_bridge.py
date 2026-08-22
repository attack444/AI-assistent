#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
agent_bridge.py — мост между VK-listener (Node) и Python-агентом (agent.py).

Выполняется ВНУТРИ контейнера ai-helper-app через:
    docker exec -w /app ai-helper-app python3 agent_bridge.py <plan|execute> <задача>

Все зависимости (pydantic/requests/openai и т.д.) и .env лежат в контейнере,
поэтому здесь не нужно ничего подгружать вручную — settings берутся из
load_settings() (core.py), profile из load_profile(), memory из MemoryStore().

Выводит одну JSON-строку:
    {"reply": "...", "tools": [...], "error": null}
или {"reply": "", "tools": [], "error": "..."}

Режимы:
    plan     — read-only: агент составляет план, НЕ меняет файлы и не деплоит.
    execute  — полный run_agent с tools (правки кода/файлов/контента).
Опасные действия (деплой/restart) в любом случае подтверждаются в VK ДО вызова.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import List, Optional


def run_agent_call(user_message: str, mode: str) -> dict:
    """Вызывает run_agent и собирает текст/инструменты. mode: plan|execute."""
    try:
        from agent import run_agent
        from core import load_settings
        from memory import MemoryStore
        from profile import load_profile

        settings = load_settings()
        profile = load_profile()
        memory = MemoryStore()

        # Контекст задачи: если упоминается сайт — пробуем каталог /opt/sites.
        # Внутри контейнера /opt/sites примонтирован (bind /var/ai-helper/sites).
        site_root: Optional[Path] = None
        low = user_message.lower()
        for cand in ("5mb2", "ai", "neobrain", "utro"):
            p = Path("/opt/sites") / cand
            if p.is_dir() and cand.lower() in low:
                site_root = p
                break
        # Если явно не указан сайт — по умолчанию корень проекта /app
        project_root = site_root or Path("/app")

        if mode == "plan":
            # read-only: просим агента только описать план, без правок
            prompt = (
                "Это запрос от владельца сервера. Составь КРАТКИЙ ПЛАН действий "
                "(read-only, ничего не меняй, не запускай инструменты записи/деплоя).\n"
                "Задача: " + user_message + "\n"
                "Требования:\n"
                "1) Максимум 5-7 пронумерованных шагов.\n"
                "2) Без повторений и одинаковых пунктов.\n"
                "3) Один шаг — одна строка.\n"
                "Верни только сам план, без вступлений и выводов."
            )
        else:
            prompt = (
                "Это запрос от владельца сервера на ИЗМЕНЕНИЕ "
                "(правка кода/контента/актуализация). Выполни задачу аккуратно, "
                "безопасными инструментами, не ломая рабочие конфиги. "
                "Задача: " + user_message
            )

        texts: List[str] = []
        tools: List[str] = []
        for ev in run_agent(
            user_message=prompt,
            chat_history=[],
            project_root=project_root,
            profile=profile,
            memory=memory,
            llm_model=settings.llm_model,
            ollama_host=settings.ollama_host,
            context_window=settings.context_window,
            fast_llm_model=settings.fast_llm_model,
            groq_api_key=settings.groq_api_key,
            groq_model=settings.groq_model,
            deepseek_api_key=settings.deepseek_api_key
            or os.environ.get("DEEPSEEK_API_KEY", ""),
            deepseek_model=settings.deepseek_model
            or os.environ.get("DEEPSEEK_MODEL", "deepseek-chat"),
            http_proxy=settings.http_proxy,
        ):
            if getattr(ev, "type", "") == "text" and getattr(ev, "content", ""):
                texts.append(ev.content)
            if getattr(ev, "type", "") == "tool_call" and getattr(ev, "tool_name", ""):
                tools.append(ev.tool_name)
        reply = "".join(texts).strip()
        return {"reply": reply[:4000], "tools": tools[:30], "error": None}
    except Exception as exc:
        return {"reply": "", "tools": [], "error": str(exc)[:800]}


def main() -> int:
    if len(sys.argv) < 3:
        print(json.dumps(
            {"reply": "", "tools": [], "error": "usage: agent_bridge.py <plan|execute> <task>"},
            ensure_ascii=False,
        ))
        return 2
    mode = sys.argv[1]
    task = " ".join(sys.argv[2:]).strip()
    if mode not in ("plan", "execute"):
        print(json.dumps(
            {"reply": "", "tools": [], "error": "mode должен быть plan или execute"},
            ensure_ascii=False,
        ))
        return 2
    if not task:
        print(json.dumps({"reply": "", "tools": [], "error": "пустая задача"}, ensure_ascii=False))
        return 2
    result = run_agent_call(task, mode)
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
