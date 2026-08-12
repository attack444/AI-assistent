"""GitHub Personal Access Token — привязка к аккаунту Studio (без OAuth callback)."""
from __future__ import annotations

import json
import os
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

USERS_DIR = Path(os.environ.get("PUBLIC_USERS_DIR", "/root/.ai-helper/public-users"))
USERS_FILE = USERS_DIR / "users.json"
_lock = threading.RLock()

# ghp_... or github_pat_...
_TOKEN_RE = re.compile(r"^(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})$")


def _users() -> Dict[str, dict]:
    if not USERS_FILE.is_file():
        return {}
    try:
        return json.loads(USERS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save(users: Dict[str, dict]) -> None:
    USERS_DIR.mkdir(parents=True, exist_ok=True)
    tmp = USERS_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(users, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(USERS_FILE)


def _mask_token(token: str) -> str:
    if len(token) < 12:
        return "***"
    return token[:7] + "…" + token[-4:]


def verify_github_token(token: str) -> Tuple[bool, Dict[str, Any]]:
    """Validate PAT via GitHub API GET /user."""
    token = (token or "").strip()
    if not _TOKEN_RE.match(token):
        return False, {"error": "Неверный формат токена (ожидается ghp_… или github_pat_…)"}
    req = urllib.request.Request(
        "https://api.github.com/user",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "NeoBrain-Studio",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return True, {
            "login": data.get("login"),
            "name": data.get("name") or data.get("login"),
            "avatar_url": data.get("avatar_url"),
        }
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")[:200]
        return False, {"error": f"GitHub {exc.code}: {body}"}
    except Exception as exc:
        return False, {"error": str(exc)}


def set_github_token(email: str, token: str) -> Dict[str, Any]:
    email = (email or "").strip().lower()
    ok, info = verify_github_token(token)
    if not ok:
        raise ValueError(info.get("error") or "Токен не принят GitHub")
    with _lock:
        users = _users()
        u = users.get(email)
        if not u:
            raise PermissionError("Пользователь не найден")
        u["github"] = {
            "login": info.get("login"),
            "name": info.get("name"),
            "avatar_url": info.get("avatar_url"),
            "token": token,
            "connected_at": __import__("time").time(),
        }
        users[email] = u
        _save(users)
    return {
        "ok": True,
        "login": info.get("login"),
        "name": info.get("name"),
        "avatar_url": info.get("avatar_url"),
        "token_mask": _mask_token(token),
    }


def clear_github_token(email: str) -> Dict[str, Any]:
    email = (email or "").strip().lower()
    with _lock:
        users = _users()
        u = users.get(email)
        if not u:
            return {"ok": True}
        u.pop("github", None)
        users[email] = u
        _save(users)
    return {"ok": True}


def github_status(email: str) -> Dict[str, Any]:
    email = (email or "").strip().lower()
    with _lock:
        u = _users().get(email) or {}
        gh = u.get("github") or {}
    if not gh.get("token"):
        return {"connected": False}
    return {
        "connected": True,
        "login": gh.get("login"),
        "name": gh.get("name"),
        "avatar_url": gh.get("avatar_url"),
        "token_mask": _mask_token(gh.get("token") or ""),
    }


def get_token_for_user(email: str) -> Optional[str]:
    """Internal: agent/tools may use stored PAT."""
    email = (email or "").strip().lower()
    with _lock:
        gh = (_users().get(email) or {}).get("github") or {}
    return gh.get("token") or None


def list_repos(email: str, page: int = 1, per_page: int = 30) -> Dict[str, Any]:
    """
    Список репозиториев подключённого GitHub-аккаунта (свои + где есть доступ),
    отсортированный по последней активности. Реальный вызов GET /user/repos —
    без него "clone one of my repos" в Studio не из чего было бы выбрать.
    """
    token = get_token_for_user(email)
    if not token:
        return {"ok": False, "error": "GitHub не подключён. Подключи PAT в Studio."}

    page = max(1, int(page or 1))
    per_page = max(1, min(int(per_page or 30), 100))
    url = (
        "https://api.github.com/user/repos"
        f"?sort=updated&per_page={per_page}&page={page}&affiliation=owner,collaborator,organization_member"
    )
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "NeoBrain-Studio",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        repos = [
            {
                "name": r.get("name"),
                "full_name": r.get("full_name"),
                "private": r.get("private"),
                "clone_url": r.get("clone_url"),
                "default_branch": r.get("default_branch"),
                "updated_at": r.get("updated_at"),
                "description": r.get("description"),
            }
            for r in data
        ]
        return {"ok": True, "repos": repos, "page": page, "per_page": per_page}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")[:200]
        return {"ok": False, "error": f"GitHub {exc.code}: {body}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
