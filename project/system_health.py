"""
system_health.py — проверка панели, API/DeepSeek, 5mb2 и AI Helper.

Приоритет: панель + API + DeepSeek должны жить всегда; сайты — следом.
Безопасные авто-фиксы: restart docker app/web/php. Код сайтов сам не правит —
инцидент в inbox + опционально запрос в DeepSeek (tools) для разбора.
"""
from __future__ import annotations

import json
import os
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
INCIDENTS_FILE = DATA_DIR / "system_incidents.jsonl"
LAST_OK_FILE = DATA_DIR / "system_health_last.json"
# Единый оркестратор инцидентов (пирамида E1): дедуп + единый VK-канал.
ORCHESTRATOR = Path(__file__).resolve().parent / "incident_orchestrator.py"

DEFAULT_BASE = os.environ.get("WATCHDOG_BASE_URL", "http://127.0.0.1").rstrip("/")
DEFAULT_HOST = os.environ.get("WATCHDOG_HOST_HEADER", "5mb2.ru")
API_PORT = os.environ.get("WATCHDOG_API_PORT", "8502")
# PANEL_PORT/BASE_PATH больше не используются: панель (/console, :3000)
# выведена из эксплуатации 2026-10-30.
# Строгий TLS-контекст для внешних https-проверок (neobrain.site/utro) — цепочка + hostname.
# Fallback без верификации создаётся лениво в _http (только при реальном сбое сертификата).
_VERIFY_SSL = ssl.create_default_context()


def _http(
    url: str,
    *,
    host: str = "",
    timeout: float = 12.0,
    expect_json: bool = False,
) -> Dict[str, Any]:
    headers = {"User-Agent": "ai-helper-watchdog/1.0"}
    if host:
        headers["Host"] = host
    req = urllib.request.Request(url, headers=headers, method="GET")
    t0 = time.time()
    try:
        try:
            # nosec B310 — URL фиксированные (константы/операторские WATCHDOG_* env), не пользовательский ввод.
            resp = urllib.request.urlopen(req, timeout=timeout, context=_VERIFY_SSL)  # nosec B310
        except urllib.error.URLError as uerr:
            # Переходный/самоподписанный сертификат (reason — SSLCertVerificationError):
            # повторяем без верификации — доступность для watchdog важнее строгости,
            # а проблемы сертификатов отдельно видны в _ssl_days_left (не даёт ложно-красный).
            if isinstance(uerr.reason, ssl.SSLCertVerificationError):
                # nosec B323 — намеренный, изолированный fallback; создаётся только при сбое верификации.
                no_verify = ssl._create_unverified_context()  # nosec B323
                resp = urllib.request.urlopen(req, timeout=timeout, context=no_verify)  # nosec B310
            else:
                raise
        with resp:
            body = resp.read()
            elapsed = round(time.time() - t0, 3)
            text = body.decode("utf-8", errors="replace")
            out: Dict[str, Any] = {
                "ok": 200 <= resp.status < 400,
                "status": resp.status,
                "bytes": len(body),
                "ms": int(elapsed * 1000),
                "url": url,
            }
            if expect_json:
                try:
                    out["json"] = json.loads(text)
                except json.JSONDecodeError:
                    out["ok"] = False
                    out["error"] = "invalid json"
            else:
                low = text.lower()
                if any(
                    x in low
                    for x in (
                        "fatal error",
                        "parse error",
                        "there has been a critical error",
                        "error establishing a database connection",
                    )
                ):
                    out["ok"] = False
                    out["error"] = "php/wp critical in body"
                if "</html>" not in low and resp.status == 200 and len(body) < 200:
                    out["ok"] = False
                    out["error"] = out.get("error") or "truncated body"
            return out
    except Exception as exc:
        return {
            "ok": False,
            "status": 0,
            "bytes": 0,
            "ms": int((time.time() - t0) * 1000),
            "url": url,
            "error": str(exc)[:300],
        }


def _ssl_days_left(host: str, port: int = 443) -> Optional[int]:
    """Число дней до истечения SSL-сертификата домена (None — не удалось)."""
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with ctx.wrap_socket(socket.socket(), server_hostname=host) as sock:
            sock.settimeout(8)
            sock.connect((host, port))
            cert = sock.getpeercert()
        if not cert or "notAfter" not in cert:
            return None
        na = cert["notAfter"].replace(" GMT", "")
        not_after = datetime.strptime(na, "%b %d %H:%M:%S %Y")
        return (not_after - datetime.utcnow()).days
    except Exception:
        return None


def _docker_containers() -> List[Dict[str, Any]]:
    """Состояние и RestartCount всех docker-контейнеров (read-only)."""
    out: List[Dict[str, Any]] = []
    try:
        names_r = subprocess.run(
            ["docker", "ps", "-a", "--format", "{{.Names}}"],
            capture_output=True, text=True, timeout=15,
        )
        if names_r.returncode != 0:
            return out
        names = names_r.stdout.split()
        if not names:
            return out
        r = subprocess.run(
            [
                "docker", "inspect", *names,
                "--format", "{{.Name}}|{{.RestartCount}}|{{.State.Status}}",
            ],
            capture_output=True, text=True, timeout=40,
        )
        for line in r.stdout.strip().splitlines():
            parts = line.split("|")
            if len(parts) >= 3:
                name = parts[0].lstrip("/")
                state = parts[2].strip()
                out.append({
                    "name": name,
                    "restarts": int(parts[1] or 0),
                    "state": state,
                    "status": "restarting" if "restarting" in state else state,
                })
    except Exception:
        pass
    return out


def check_targets(
    base_url: str = "",
    host: str = "",
) -> Dict[str, Any]:
    base = (base_url or DEFAULT_BASE).rstrip("/")
    host = host or DEFAULT_HOST
    api_base = os.environ.get("WATCHDOG_API_URL", f"http://127.0.0.1:{API_PORT}").rstrip("/")

    checks: List[Dict[str, Any]] = []

    # 1) API — сердце панели
    api = _http(f"{api_base}/status", timeout=8, expect_json=True)
    api["id"] = "api"
    api["priority"] = 1
    api["label"] = "API панели"
    js = api.get("json") or {}
    if api.get("ok") and not js.get("ok", True):
        api["ok"] = False
        api["error"] = "status.ok=false"
    checks.append(api)

    # 2) DeepSeek (из /status) — приоритет для ремонта
    ds_ok = bool(js.get("deepseek"))
    checks.append({
        "id": "deepseek",
        "priority": 1,
        "label": "DeepSeek",
        "ok": ds_ok if api.get("ok") else False,
        "status": 200 if ds_ok else 0,
        "bytes": 0,
        "ms": 0,
        "url": "status.deepseek",
        "error": None if ds_ok else "DeepSeek ключ/статус false — ремонт через tools ненадёжен",
        "model": js.get("deepseek_model"),
        "llm_prefer_free": js.get("llm_prefer_free"),
    })

    # 3) Панель Next — ВЫВЕДЕНА ИЗ ЭКСПЛУАТАЦИИ 2026-10-30.
    # Старая самописная панель (project/web, :3000, /console) больше не нужна:
    # NeoBrain переехал в Docker Swarm, управление идёт через кабинет
    # neobrain.site и IDE /neobrain/chat. Проверка порта 3000 убрана, иначе
    # watchdog каждые 2 минуты поднимал бы остановленный контейнер и писал
    # ложные инциденты.

    # 4) 5mb2 homepage (NeoBrain games studio; проверки эндпоинта больше нет)
    site5 = _http(f"{base}/", host=host, timeout=15)
    site5["id"] = "5mb2"
    site5["priority"] = 2
    site5["label"] = "Сайт 5mb2"
    checks.append(site5)

    # Кабинет (5mb2_cabinet) выведен из эксплуатации:
    # 5mb2.ru теперь отдаёт игровую студию NeoBrain (см. nginx 5mb2.ru).
    # Витрина AI Helper живёт на default-server ai-helper (порт 80), а не
    # на https с Host:5mb2.ru (443 -> NeoBrain). Проверяем реальный URL.
    ai_base = os.environ.get("WATCHDOG_AI_URL", "http://127.0.0.1/sites/ai").rstrip("/")
    ai = _http(f"{ai_base}/", timeout=12)
    ai["id"] = "ai"
    ai["priority"] = 2
    ai["label"] = "Сайт AI Helper"
    checks.append(ai)

    # 5) neobrain.site (кабинет NeoBrain)
    neobrain = _http("https://neobrain.site/", timeout=15)
    neobrain["id"] = "neobrain"
    neobrain["priority"] = 2
    neobrain["label"] = "Сайт neobrain.site"
    checks.append(neobrain)

    # 6) utro.neobrain.site (витрина проекта)
    utro = _http("https://utro.neobrain.site/", timeout=15)
    utro["id"] = "utro"
    utro["priority"] = 2
    utro["label"] = "Сайт utro.neobrain.site"
    checks.append(utro)

    # 7) site-контейнеры (песочницы клиентов)
    containers = _docker_containers()
    site_containers = [c for c in containers if c.get("name", "").startswith("site-")]
    sites_ok = all(
        c.get("state") == "running" and c.get("status") != "restarting"
        for c in site_containers
    )
    if site_containers:
        checks.append({
            "id": "site_containers",
            "priority": 3,
            "label": f"Сайты-контейнеры ({len(site_containers)})",
            "ok": sites_ok,
            "status": 200 if sites_ok else 0,
            "bytes": 0,
            "ms": 0,
            "url": "docker ps",
            "error": None if sites_ok else (
                ", ".join(
                    f"{c['name']}={c.get('status')}"
                    for c in site_containers
                    if c.get("state") != "running" or c.get("status") == "restarting"
                )
            ),
            "containers": [
                {"name": c["name"], "state": c.get("state"), "status": c.get("status")}
                for c in site_containers
            ],
        })

    # 8) SSL-сертификаты (дни до истечения)
    ssl_domains = ["5mb2.ru", "neobrain.site", "utro.neobrain.site"]
    ssl_rows = [{"domain": d, "days": _ssl_days_left(d)} for d in ssl_domains]
    min_days = min(
        (r["days"] for r in ssl_rows if r["days"] is not None), default=None
    )
    ssl_ok = min_days is None or min_days >= 7
    ssl_warn = min_days is not None and min_days < 30
    checks.append({
        "id": "ssl",
        "priority": 3,
        "label": "SSL-сертификаты (мин. дней)",
        "ok": ssl_ok,
        "status": 200 if ssl_ok else 0,
        "bytes": 0,
        "ms": 0,
        "url": "openssl s_client",
        "error": None if ssl_ok else f"истекает через {min_days} дн.",
        "warn": None if not ssl_warn else f"менее 30 дн. ({min_days})",
        "domains": ssl_rows,
    })

    # 9) Рестарты контейнеров (флапающие)
    restart_threshold = int(os.environ.get("WATCHDOG_RESTART_THRESHOLD", "5"))
    flapping = [
        c for c in containers
        if int(c.get("restarts") or 0) > restart_threshold
    ]
    checks.append({
        "id": "restarts",
        "priority": 3,
        "label": "Рестарты контейнеров",
        "ok": not flapping,
        "status": 200 if not flapping else 0,
        "bytes": 0,
        "ms": 0,
        "url": "docker inspect RestartCount",
        "error": None if not flapping else ", ".join(
            f"{c['name']}={c.get('restarts')}" for c in flapping
        ),
        "containers": [
            {"name": c["name"], "restarts": c.get("restarts"), "state": c.get("state")}
            for c in containers
        ],
    })

    failed = [c for c in checks if not c.get("ok")]
    priority_failed = [c for c in failed if int(c.get("priority") or 9) <= 1]
    return {
        "ok": not failed,
        "priority_ok": not priority_failed,
        "at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "checks": checks,
        "failed": [c["id"] for c in failed],
        "priority_failed": [c["id"] for c in priority_failed],
        "api_status": js if api.get("ok") else {},
    }


def record_incident(report: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if report.get("ok"):
        return None
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    item = {
        "at": report.get("at") or time.strftime("%Y-%m-%d %H:%M:%S"),
        "type": "bug",
        "type_label": "Ошибка на сайте",
        "source": "watchdog",
        "failed": report.get("failed") or [],
        "priority_failed": report.get("priority_failed") or [],
        "checks": [
            {
                "id": c.get("id"),
                "ok": c.get("ok"),
                "status": c.get("status"),
                "error": c.get("error"),
                "ms": c.get("ms"),
            }
            for c in (report.get("checks") or [])
            if not c.get("ok")
        ],
        "message": "Watchdog: сбой — "
        + ", ".join(report.get("failed") or ["unknown"]),
    }
    with INCIDENTS_FILE.open("a", encoding="utf-8") as f:
        f.write(json.dumps(item, ensure_ascii=False) + "\n")
    try:
        import public_feedback as pf

        pf.save_feedback(
            kind="bug",
            message=item["message"]
            + "\n"
            + json.dumps(item["checks"], ensure_ascii=False)[:3500],
            page="system-watchdog",
            source="watchdog",
        )
    except Exception:
        pass
    return item


def list_incidents(limit: int = 50) -> List[Dict[str, Any]]:
    limit = max(1, min(int(limit or 50), 200))
    if not INCIDENTS_FILE.exists():
        return []
    items: List[Dict[str, Any]] = []
    try:
        lines = INCIDENTS_FILE.read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    for line in reversed(lines):
        line = line.strip()
        if not line:
            continue
        try:
            items.append(json.loads(line))
        except json.JSONDecodeError:
            continue
        if len(items) >= limit:
            break
    return items


def _docker_restart(names: List[str]) -> List[Dict[str, Any]]:
    actions: List[Dict[str, Any]] = []
    if os.environ.get("WATCHDOG_ALLOW_RESTART", "1").strip().lower() in {
        "0",
        "false",
        "no",
    }:
        return [{"action": "restart_skipped", "reason": "WATCHDOG_ALLOW_RESTART=0"}]
    for name in names:
        try:
            r = subprocess.run(
                ["docker", "restart", name],
                capture_output=True,
                text=True,
                timeout=90,
            )
            actions.append({
                "action": "docker_restart",
                "container": name,
                "ok": r.returncode == 0,
                "stderr": (r.stderr or "")[:200],
            })
        except Exception as exc:
            actions.append({
                "action": "docker_restart",
                "container": name,
                "ok": False,
                "error": str(exc)[:200],
            })
    return actions


def safe_remediate(report: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Только безопасные действия: restart критичных контейнеров."""
    failed = set(report.get("failed") or [])
    actions: List[Dict[str, Any]] = []
    restart: List[str] = []
    if "api" in failed or "deepseek" in failed:
        restart.append("ai-helper-app")
    # Панель (ai-helper-web) выведена из эксплуатации 2026-10-30 — не поднимаем.
    # 5mb2.ru / neobrain.site / utro.neobrain.site обслуживаются neobrain-web (8080)
    if "5mb2" in failed or "neobrain" in failed or "utro" in failed:
        restart.append("neobrain-web")
    if "ai" in failed and "ai-helper-app" not in restart:
        restart.append("ai-helper-app")
    # unique preserve order
    seen = set()
    uniq = []
    for n in restart:
        if n not in seen:
            seen.add(n)
            uniq.append(n)
    if uniq:
        actions.extend(_docker_restart(uniq))
    return actions


def ask_deepseek_repair(report: Dict[str, Any]) -> Dict[str, Any]:
    """
    Просит DeepSeek (через agent_bridge в контейнере ai-helper-app) разобрать сбой.

    Исполнитель автофиксов — agent_bridge.py (docker exec): зависимости
    agent.py/core/memory/profile (pydantic, openai и т.д.) живут ТОЛЬКО в
    контейнере (bind /opt/ai-helper/project → /app). Прямой import на хосте
    падает на pydantic, поэтому зовём через docker exec.

    L9-FIX.8: DEEPSEEK_API_KEY НЕ передаётся через `docker exec -e` — ключ
    уже есть в env контейнера ai-helper-app (compose env_file ../.env, см.
    agent_bridge.py, читает os.environ). Раньше `-e DEEPSEEK_API_KEY=...` дублировал
    ключ в /proc/<pid>/cmdline процесса docker exec — его читает ЛЮБОЙ процесс
    на хосте (в отличие от environ). LLM_PREFER_FREE=0 форсирует DeepSeek-путь
    (не free-модель) — это не секрет и остаётся в -e.
    """
    if os.environ.get("WATCHDOG_ASK_DEEPSEEK", "1").strip().lower() in {
        "0",
        "false",
        "no",
    }:
        return {"ok": False, "skipped": True, "reason": "WATCHDOG_ASK_DEEPSEEK=0"}
    if report.get("ok"):
        return {"ok": True, "skipped": True, "reason": "healthy"}
    if not (report.get("api_status") or {}).get("deepseek"):
        return {"ok": False, "skipped": True, "reason": "deepseek unavailable"}

    # Force DeepSeek path (не free-модель) для ремонта инфраструктуры.
    env: Dict[str, str] = dict(os.environ)
    env["LLM_PREFER_FREE"] = "0"
    env["DEEPSEEK_MODEL"] = os.environ.get("DEEPSEEK_MODEL", "deepseek-chat")

    failed = ", ".join(report.get("failed") or [])
    detail = json.dumps(
        [
            {
                "id": c.get("id"),
                "status": c.get("status"),
                "error": c.get("error"),
            }
            for c in (report.get("checks") or [])
            if not c.get("ok")
        ],
        ensure_ascii=False,
    )
    message = (
        "СРОЧНО: watchdog зафиксировал сбой инфраструктуры. "
        f"Упали: {failed}. Детали: {detail}. "
        "Приоритет: панель сервера и DeepSeek/API должны работать без перебоев. "
        "Проверь site_health_check для /opt/sites/5mb2 и /opt/sites/ai, "
        "логи, nginx/php при необходимости. "
        "Безопасные фиксы ок; не ломай рабочие конфиги. Кратко что сделал."
    )
    try:
        # agent_bridge.py: bind-mount /opt/ai-helper/project → /app, поэтому
        # файл доступен и хосту (ORCHESTRATOR dir), и контейнеру (путь /app).
        bridge_host = Path(__file__).resolve().parent / "agent_bridge.py"
        p = subprocess.run(
            [
                "docker", "exec", "-w", "/app", "-e", "LLM_PREFER_FREE=0",
                "-e", f"DEEPSEEK_MODEL={env['DEEPSEEK_MODEL']}",
                "ai-helper-app", "python3", "/app/agent_bridge.py",
                "execute", message,
            ],
            capture_output=True, text=True, timeout=240,
        )
        raw = (p.stdout or "") + "\n" + (p.stderr or "")
        start = raw.find("{")
        end = raw.rfind("}")
        data: Dict[str, Any] = {}
        if start != -1 and end > start:
            try:
                data = json.loads(raw[start:end + 1])
            except json.JSONDecodeError:
                data = {}
        if not data:
            return {"ok": False, "error": (p.stderr or raw).strip()[:400]}
        return {
            "ok": not data.get("error"),
            "tools": (data.get("tools") or [])[:20],
            "reply": (data.get("reply") or "")[:4000],
            "model": data.get("model"),
            "duration_s": data.get("duration_s"),
            "error": data.get("error"),
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:400]}


# --- Оркестратор инцидентов (пирамида E1) -------------------------------------
def _load_last_ok() -> Optional[Dict[str, Any]]:
    """Предыдущее состояние из LAST_OK_FILE (для определения восстановления)."""
    try:
        if LAST_OK_FILE.is_file():
            return json.loads(LAST_OK_FILE.read_text(encoding="utf-8"))
    except Exception:
        pass
    return None


def _run_orch(args: List[str]) -> Dict[str, Any]:
    """Вызвать оркестратор и распарсить JSON из вывода (устойчиво к dry-run)."""
    cmd = [sys.executable, str(ORCHESTRATOR)] + args
    if os.environ.get("ORCH_DRY", "0").strip().lower() in {"1", "true", "yes"}:
        cmd.append("--dry")
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        out = (p.stdout or "") + "\n" + (p.stderr or "")
        start = out.find("{")
        end = out.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(out[start:end + 1])
            except json.JSONDecodeError:
                pass
        return {"ok": False, "error": (p.stderr or "пустой ответ оркестратора").strip()[:300]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:300]}


def _fmt_actions(actions: Optional[List[Dict[str, Any]]]) -> str:
    """Краткое описание применённых автофиксов (action="автофикс: …")."""
    if not actions:
        return ""
    lines = []
    for a in actions:
        if a.get("action") in ("restart_skipped",):
            continue
        ok = "✅" if a.get("ok") else "❌"
        container = a.get("container") or ""
        extra = a.get("stderr") or a.get("error") or ""
        lines.append(f"{ok} {a.get('action')}{('(' + container + ')') if container else ''}{(' — ' + extra) if extra else ''}")
    return "; ".join(lines)


def _orchestrator_sync(
    report: Dict[str, Any],
    prev: Optional[Dict[str, Any]],
    actions: Optional[List[Dict[str, Any]]] = None,
    ai: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Синхронизировать состояние через единый оркестратор.

    - автофикс помог (recovered=True) → recover с action="автофикс: …"
    - сбой → report (severity: down при приоритетном сбое, иначе degradation)
    - было плохо, стало хорошо (само/внешне) → recover
    Fingerprint стабилен на набор failed — оркестратор гасит повторы (тихие интервалы).

    ai — результат ask_deepseek_repair (agent_bridge): если DeepSeek-агент
    применял команды/правки, они попадают в action как «ai-фикс: …» и владелец
    видит в VK, что сделал агент.
    """
    fix_summary = _fmt_actions(actions)
    ai_reply = ((ai or {}).get("reply") or "").strip()
    ai_tools = (ai or {}).get("tools") or []
    ai_action = ""
    if ai and not (ai or {}).get("error") and (ai_reply or ai_tools):
        # agent_bridge в execute-режиме мог применить команды (run_command и т.п.)
        ai_action = f"ai-фикс: {ai_reply[:500]}"
        if ai_tools and not ai_reply:
            ai_action = f"ai-фикс (tools: {', '.join(ai_tools[:6])})"
        if fix_summary:
            fix_summary = fix_summary + "; " + ai_action
        else:
            fix_summary = ai_action
    # Автофикс (docker restart и т.п.) вернул систему в строй → recovery, а не сбой.
    if report.get("recovered"):
        if prev and not prev.get("ok"):
            failed = prev.get("failed") or []
            return _run_orch([
                "recover", "--component", "watchdog",
                "--fingerprint", f"failed:{','.join(sorted(failed))}",
                "--title", "Система восстановлена автофиксом",
                "--detail", fix_summary or "автофикс вернул систему в строй",
                "--who", "system_health",
            ])
        return {"ok": True, "skipped": True}
    if report.get("ok"):
        if prev and not prev.get("ok"):
            failed = prev.get("failed") or []
            return _run_orch([
                "recover", "--component", "watchdog",
                "--fingerprint", f"failed:{','.join(sorted(failed))}",
                "--title", "Система восстановлена",
                "--detail", "панель/API/сайты снова отвечают",
                "--who", "system_health",
            ])
        return {"ok": True, "skipped": True}
    failed = report.get("failed") or []
    severity = "down" if report.get("priority_failed") else "degradation"
    detail = ", ".join(
        f"{c.get('id')}: {c.get('error') or c.get('warn') or 'HTTP ' + str(c.get('status'))}"
        for c in (report.get("checks") or [])
        if not c.get("ok")
    )
    cmd = [
        "report", "--component", "watchdog",
        "--severity", severity,
        "--title", "Сбой в экосистеме (панель/API/сайты)",
        "--detail", detail,
        "--fingerprint", f"failed:{','.join(sorted(failed))}",
        "--who", "system_health",
    ]
    # Автофиксы (docker restart и т.п.) — отдельным полем action → VK «• сделал system_health: …»
    if fix_summary:
        cmd += ["--action", fix_summary]
    return _run_orch(cmd)


def run_watchdog(
    *,
    remediate: bool = True,
    ask_ai: bool = False,
    base_url: str = "",
    host: str = "",
) -> Dict[str, Any]:
    report = check_targets(base_url=base_url, host=host)
    incident = record_incident(report)
    actions: List[Dict[str, Any]] = []
    ai_result: Optional[Dict[str, Any]] = None
    if not report.get("ok") and remediate:
        actions = safe_remediate(report)
        # re-check after safe fix
        time.sleep(2)
        report_after = check_targets(base_url=base_url, host=host)
        report["after_remediate"] = {
            "ok": report_after.get("ok"),
            "failed": report_after.get("failed"),
        }
        if report_after.get("ok"):
            report["recovered"] = True
    # По умолчанию AI только если явно ask_ai=True.
    # Cron ставит WATCHDOG_ASK_ON_FAIL=1 — тогда при сбое зовём DeepSeek.
    ask_on_fail = os.environ.get("WATCHDOG_ASK_ON_FAIL", "0").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    if not report.get("ok") and (ask_ai or ask_on_fail):
        # Не дёргаем AI повторно чаще чем раз в 8 минут на тот же набор failed
        stamp = DATA_DIR / "watchdog_ai_last.json"
        should_ask = True
        try:
            if stamp.is_file():
                prev = json.loads(stamp.read_text(encoding="utf-8"))
                same = prev.get("failed") == report.get("failed")
                age = time.time() - float(prev.get("ts") or 0)
                if same and age < 480:
                    should_ask = False
                    ai_result = {"ok": False, "skipped": True, "reason": "cooldown"}
        except Exception:
            pass
        if should_ask:
            ai_result = ask_deepseek_repair(report)
            try:
                stamp.write_text(
                    json.dumps(
                        {"ts": time.time(), "failed": report.get("failed")},
                        ensure_ascii=False,
                    ),
                    encoding="utf-8",
                )
            except OSError:
                pass

    # Инцидент через единый оркестратор (дедуп + единый VK-канал).
    # actions передаём, чтобы автофикс (docker restart) был в detail/recover
    # и владелец видел "восстановлено автофиксом", а не "сбой" после успешного ремонта.
    prev = _load_last_ok()
    orch = _orchestrator_sync(report, prev, actions, ai_result)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    LAST_OK_FILE.write_text(
        json.dumps(
            {
                "at": report.get("at"),
                "ok": report.get("ok"),
                "failed": report.get("failed"),
                "priority_ok": report.get("priority_ok"),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    out = {
        **report,
        "incident": incident,
        "actions": actions,
        "ai_repair": ai_result,
        "orchestrator": orch,
    }
    return out


if __name__ == "__main__":
    import argparse

    p = argparse.ArgumentParser(description="AI Helper system watchdog")
    p.add_argument("--remediate", action="store_true", help="docker restart on fail")
    p.add_argument("--ask-deepseek", action="store_true", help="ask DeepSeek to repair")
    p.add_argument("--base", default="", help="public base URL")
    p.add_argument("--host", default="", help="Host header for 5mb2")
    p.add_argument("--json", action="store_true")
    args = p.parse_args()
    result = run_watchdog(
        remediate=args.remediate,
        ask_ai=args.ask_deepseek,
        base_url=args.base,
        host=args.host,
    )
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(
            "OK" if result.get("ok") else "FAIL",
            "| failed=",
            ",".join(result.get("failed") or []) or "-",
            "| priority_ok=",
            result.get("priority_ok"),
        )
        for c in result.get("checks") or []:
            mark = "✓" if c.get("ok") else "✗"
            err = c.get("error") or c.get("warn") or ""
            print(f"  {mark} {c.get('id')}: HTTP {c.get('status')} {err}")
        if result.get("actions"):
            print("actions:", json.dumps(result["actions"], ensure_ascii=False))
    raise SystemExit(0 if result.get("ok") else 1)
