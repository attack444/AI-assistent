"""NeoBrain Studio Pro agent — scoped file tools inside a public deploy sandbox."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, FrozenSet, Generator, List, Optional

from agent import AgentEvent, run_agent
from memory import MemoryStore
from profile import UserProfile
import public_plans as pp
import public_deploy as pd

# Plans that unlock agent mode in /studio
AGENT_PLANS = frozenset({"pro", "owner"})

# File/code tools only — no shell, hosting, DNS, self-update, or Windows tools.
STUDIO_TOOL_NAMES: FrozenSet[str] = frozenset({
    "read_file", "read_file_lines", "write_file", "str_replace",
    "create_file", "delete_file", "mkdir_path", "copy_path", "move_path",
    "apply_edits", "list_dir", "find_files", "smart_search",
    "search_code", "format_code", "diff_preview",
    "save_memory",
})

GITHUB_TOOL_NAMES: FrozenSet[str] = frozenset({
    "github_create_pr", "github_pr_list", "github_issue_list", "git_run",
})

STUDIO_SYSTEM = """Ты AI-агент NeoBrain Studio для клиента с тарифом Pro.
Работаешь ТОЛЬКО внутри папки текущего проекта (статический сайт на /sites/…).
Можешь читать и править HTML, CSS, JS и связанные файлы через инструменты.

Правила:
- Отвечай по-русски, кратко; после правок кратко перечисли что изменил.
- Не выходи за пределы проекта, не трогай сервер, WordPress, nginx, БД.
- Не выдумывай файлы — сначала list_dir или read_file.
- Для SEO: правь title, meta description, canonical, alt у картинок.
- Если задача вне возможностей — скажи честно и предложи ручной шаг."""


def can_use_agent(plan_id: str) -> bool:
    return pp.normalize_plan(plan_id or "") in AGENT_PLANS


def tool_allowlist_for_user(email: str) -> FrozenSet[str]:
    tools = set(STUDIO_TOOL_NAMES)
    if email:
        try:
            import github_link as gh
            if gh.github_status(email).get("connected"):
                tools |= GITHUB_TOOL_NAMES
        except Exception:
            pass
    return frozenset(tools)


def resolve_site_root(name: str, token: str) -> Path:
    name = (name or "").strip()
    if not pd.verify_token(name, token or ""):
        raise PermissionError("Неверный token или срок истёк")
    root = (pd.SITES_ROOT / name).resolve()
    if not root.is_dir():
        raise FileNotFoundError("Сайт не найден")
    return root


def _studio_profile(user_name: str = "") -> UserProfile:
    return UserProfile(
        name=user_name or "Studio",
        style="кратко, правки через tools",
        auto_apply_edits=True,
        private_mode=False,
        verbosity="normal",
    )


def stream_studio_agent(
    message: str,
    history: Any,
    *,
    site_name: str,
    site_token: str,
    plan_id: str,
    user_email: str = "",
    user_name: str = "",
    settings: Any = None,
) -> Generator[AgentEvent, None, None]:
    """Run the panel agent loop scoped to one public deploy site."""
    if not can_use_agent(plan_id):
        yield AgentEvent(
            type="error",
            content="Агент с правками доступен на тарифе Pro. Апгрейд в кабинете или напишите владельцу.",
        )
        yield AgentEvent(type="done")
        return

    message = (message or "").strip()
    if not message:
        yield AgentEvent(type="error", content="Пустое сообщение")
        yield AgentEvent(type="done")
        return

    if not site_name or not site_token:
        yield AgentEvent(
            type="error",
            content="Выбери проект с token (добавь сайт в боковой панели после деплоя).",
        )
        yield AgentEvent(type="done")
        return

    try:
        project_root = resolve_site_root(site_name, site_token)
    except (PermissionError, FileNotFoundError, ValueError) as exc:
        yield AgentEvent(type="error", content=str(exc))
        yield AgentEvent(type="done")
        return

    if settings is None:
        from core import load_settings
        settings = load_settings()

    hist: List[Dict[str, str]] = []
    if isinstance(history, list):
        for item in history[-12:]:
            if not isinstance(item, dict):
                continue
            role = (item.get("role") or "").strip()
            content = (item.get("content") or "").strip()
            if role in ("user", "assistant") and content:
                hist.append({"role": role, "content": content[:4000]})

    augmented = (
        f"{STUDIO_SYSTEM}\n\nПроект: {site_name} ({project_root}).\n\n"
        f"Запрос: {message}"
    )

    allowlist = tool_allowlist_for_user(user_email)
    memory = MemoryStore()
    profile = _studio_profile(user_name)

    yield AgentEvent(type="info", content=f"studio_agent:{site_name}")

    for ev in run_agent(
        user_message=augmented,
        chat_history=hist,
        project_root=project_root,
        profile=profile,
        memory=memory,
        llm_model=settings.llm_model,
        ollama_host=settings.ollama_host,
        context_window=settings.context_window,
        fast_llm_model=settings.fast_llm_model,
        groq_api_key=settings.groq_api_key,
        groq_model=settings.groq_model,
        deepseek_api_key=settings.deepseek_api_key,
        deepseek_model=settings.deepseek_model,
        http_proxy=settings.http_proxy,
        tool_allowlist=allowlist,
        force_tools=True,
        user_email=user_email,
    ):
        yield ev
