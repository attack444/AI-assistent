#!/usr/bin/env python3
"""
incident_orchestrator.py — единый оркестратор инцидентов (E1, «пирамида»).

Задача: любой сенсор (watchdog, vps_monitor, ops_advisor, content_audit,
support_agent, alert) сообщает сюда факт о проблеме/восстановлении, а оркестратор:

  1) ведёт ЕДИНЫЙ реестр инцидентов ~/.ai-helper/incidents.jsonl
     (совместим с уже существующим system_incidents.jsonl — сюда пишем все);
  2) дедуплицирует повторные инциденты по ключу (component, fingerprint);
  3) применяет «тихие» интервалы (quiet) — повтор по тому же ключу молчит;
  4) при восстановлении шлёт recovery-сообщение ОДИН раз;
  5) шлёт VK в едином формате (§4 MONITORING_PYRAMID.md):
     [🟥 СБОЙ|🟧 ДЕГРАДАЦИЯ|🟩 ВОССТАНОВЛЕНО|🟦 ЛИД|🟪 ЭСКАЛАЦИЯ] заголовок
     • что случилось (факт)
     • что сделал агент (авто-фикс / запросил подтверждение)
     • повторная проверка: ОК / всё ещё проблема

Интерфейс (CLI):
  incident_orchestrator.py report --component api --severity down \
      --title "API панели не отвечает" --detail "HTTP 502" \
      --fingerprint "502" --action "restarted ai-helper-app" --url "..."
  incident_orchestrator.py recover --component api --fingerprint "502" \
      --title "API панели восстановлен" --detail "..."
  incident_orchestrator.py emit  --category LEAD --title "Новый лид" \
      --detail "Иван, +7..." --action "создан тикет"
  incident_orchestrator.py status          # сводка за последние N часов
  incident_orchestrator.py list --limit 20 # последние записи реестра

Скрипт не зависит от Docker: VK отправляет через готовый Node-модуль
(neobrain-web /app/src/vk.js sendAdminAlert) — тот же канал, что у
watchdog-alert.sh / content-audit-notify.sh. Поэтому на хосте достаточно
docker CLI + Bash.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Консоль в любом окружении (Windows cp1251 / Linux) — UTF-8, без крашей на эмодзи.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

# --- Настройка ----------------------------------------------------------------
DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
INCIDENTS_FILE = DATA_DIR / "incidents.jsonl"
STATE_FILE = DATA_DIR / "incident_orchestrator.state.json"

VK_CONTAINER = os.environ.get("VK_CONTAINER", "neobrain-web")
VK_MODULE = os.environ.get("VK_MODULE", "/app/src/vk.js")
VK_FUNC = os.environ.get("VK_FUNC", "sendAdminAlert")

# «Тихие» интервалы (секунды) на ключ (component, fingerprint), по умолчанию.
DEFAULT_QUIET = {
    "down": int(os.environ.get("INCIDENT_QUIET_DOWN", "1800")),        # 30 мин — сбой
    "degradation": int(os.environ.get("INCIDENT_QUIET_DEGRADATION", "3600")),  # 1 ч — деградация
    "recover": int(os.environ.get("INCIDENT_QUIET_RECOVER", "3600")),  # 1 ч — recovery
    "lead": int(os.environ.get("INCIDENT_QUIET_LEAD", "0")),           # лиды — всегда
    "escalation": int(os.environ.get("INCIDENT_QUIET_ESCALATION", "1800")),
}

# Маппинг severity → категория VK (единый формат §4).
CATEGORY_BY_SEVERITY = {
    "down": "🟥 СБОЙ",
    "degradation": "🟧 ДЕГРАДАЦИЯ",
    "recover": "🟩 ВОССТАНОВЛЕНО",
    "lead": "🟦 ЛИД",
    "escalation": "🟪 ЭСКАЛАЦИЯ",
}


# --- Реестр ------------------------------------------------------------------
def _read_lines(path: Path) -> list[dict]:
    if not path.is_file():
        return []
    rows = []
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    except OSError:
        return []
    return rows


def _append_line(path: Path, obj: dict) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(obj, ensure_ascii=False) + "\n")
    except OSError as exc:
        print(f"[incident_orchestrator] не удалось записать реестр: {exc}", file=sys.stderr)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _ts_now() -> float:
    return time.time()


def _load_state() -> dict:
    if not STATE_FILE.is_file():
        return {}
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_state(state: dict) -> None:
    try:
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError as exc:
        print(f"[incident_orchestrator] не удалось сохранить state: {exc}", file=sys.stderr)


def make_fingerprint(key: str, value: str) -> str:
    """Стабильный идентификатор инцидента по содержимому (для дедупа)."""
    # SHA-256 вместо SHA-1 (bandit B324): fingerprint не security-критичен (дедуп
    # инцидентов), но усечён до 16 hex-символов — достаточно для идентификатора.
    return hashlib.sha256(f"{key}|{value}".encode("utf-8")).hexdigest()[:16]


def should_send(component: str, fp: str, severity: str, now: float) -> tuple[bool, str]:
    """Решение «слать ли VK» по state: анти-спам по ключу (component, fingerprint)."""
    key = f"{component}:{fp}"
    state = _load_state()
    prev = state.get(key, {})

    if severity == "recover":
        # Recovery шлём сразу, как только был активный инцидент (без «тихого»
        # интервала — восстановление важно). Анти-спам даёт сам prev: если не было
        # активного инцидента (state != active) — recovery не отправляем.
        if prev.get("state") != "active":
            return False, "recovery без активного инцидента"
        return True, "recovery"

    quiet = DEFAULT_QUIET.get(severity, DEFAULT_QUIET["degradation"])
    # Если сейчас «активен» и это повтор того же — тишина.
    if prev.get("state") == "active" and prev.get("severity") == severity:
        last = float(prev.get("last_sent_ts") or 0)
        if now - last < quiet:
            return False, "повтор в тихом интервале"
        # Интервал истёк — можно обновить («эскалация» по времени).
        return True, "повтор после тихого интервала (обновление)"
    # Первое появление проблемы (state был active с другим fingerprint или отсутствует).
    return True, "новый инцидент"


def update_state(component: str, fp: str, severity: str, now: float) -> None:
    key = f"{component}:{fp}"
    state = _load_state()
    entry = state.get(key, {})
    entry.update({
        "state": "active" if severity != "recover" else "resolved",
        "severity": severity,
        "last_sent_ts": now,
        "last_at": _now(),
    })
    state[key] = entry
    _save_state(state)


def resolve_state(component: str, fp: str) -> None:
    """После recovery убираем ключ из state (активных инцидентов больше нет)."""
    state = _load_state()
    key = f"{component}:{fp}"
    if key in state:
        state[key]["state"] = "resolved"
        _save_state(state)


# --- Формат VK (§4) -----------------------------------------------------------
def format_vk(
    *,
    category: str,
    title: str,
    detail: str = "",
    action: str = "",
    recheck: str = "",
    url: str = "",
    who: str = "агент",
) -> str:
    """Единый формат сообщения. Пустые поля опускаются."""
    lines = [f"[{category}] {title}"]
    if detail:
        lines.append(f"• {detail}")
    if action:
        lines.append(f"• сделал {who}: {action}")
    if recheck:
        lines.append(f"• повторная проверка: {recheck}")
    if url:
        lines.append(f"• {url}")
    return "\n".join(lines)


def send_vk(message: str) -> dict:
    """Отправка через Node-модуль neobrain-web sendAdminAlert (единый канал).

    Важно: сообщение передаётся в Node через ПЕРЕМЕННУЮ ОКРУЖЕНИЯ MSG
    (docker exec -e MSG=...), а НЕ через stdin — иначе в Node приходит
    process.env.MSG === undefined и в VK уходит текст «undefined».
    """
    if not message.strip():
        return {"ok": False, "skipped": True, "reason": "пустое сообщение"}
    script = (
        f"const {{ {VK_FUNC} }} = require('{VK_MODULE}'); "
        f"{VK_FUNC}(process.env.MSG)"
        f".then(r => {{ console.log(JSON.stringify(r)); process.exit(r.ok ? 0 : 1); }})"
        f".catch(e => {{ console.error(String(e)); process.exit(2); }});"
    )
    # Проброс сообщения как переменной окружения (исправление «undefined»).
    docker_env = dict(os.environ)
    docker_env["MSG"] = message
    try:
        p = subprocess.run(
            ["docker", "exec", "-e", "MSG", VK_CONTAINER, "node", "-e", script],
            env=docker_env,
            capture_output=True,
            text=True,
            timeout=60,
        )
        out = p.stdout.strip() or p.stderr.strip() or ""
        try:
            return json.loads(out)
        except json.JSONDecodeError:
            return {"ok": p.returncode == 0, "raw": out[:300]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:300]}


def vk_dry(message: str) -> dict:
    """Dry-run: печатаем сообщение и возвращаем успех (без реальной отправки)."""
    print("--- VK (dry-run) ---")
    print(message)
    return {"ok": True, "dry": True}


# --- Основные действия --------------------------------------------------------
def report_incident(
    *,
    component: str,
    severity: str,
    title: str,
    detail: str = "",
    fingerprint: str = "",
    action: str = "",
    recheck: str = "",
    url: str = "",
    who: str = "агент",
    dry: bool = False,
    quiet_override: int | None = None,
) -> dict:
    """Зарегистрировать инцидент, решить по анти-спаму, при необходимости — VK."""
    now = _now()
    ts = _ts_now()
    fp = fingerprint or make_fingerprint(component, f"{title}|{detail}|{fingerprint}")
    category = CATEGORY_BY_SEVERITY.get(severity, "🟧 ДЕГРАДАЦИЯ")

    # Дедуп + тихий интервал
    send, reason = should_send(component, fp, severity, ts)
    entry = {
        "ts": now,
        "component": component,
        "severity": severity,
        "category": category,
        "fingerprint": fp,
        "title": title,
        "detail": detail,
        "action": action,
        "recheck": recheck,
        "url": url,
        "who": who,
        "notify": {"send": send, "reason": reason},
    }
    _append_line(INCIDENTS_FILE, entry)

    # Второй журнал — совместимость со старыми consumer'ами (system_incidents.jsonl).
    compat = {
        "at": now,
        "type": "incident",
        "type_label": category,
        "source": "orchestrator",
        "component": component,
        "severity": severity,
        "fingerprint": fp,
        "failed": [component],
        "message": f"[{category}] {title}" + (f" — {detail}" if detail else ""),
        "checks": [{"id": component, "ok": False, "error": detail}],
    }
    _append_line(DATA_DIR / "system_incidents.jsonl", compat)

    if not send:
        update_state(component, fp, severity, ts)
        return {**entry, "sent": False, "reason": reason}

    message = format_vk(
        category=category, title=title, detail=detail, action=action,
        recheck=recheck, url=url, who=who,
    )
    if dry:
        vk_dry(message)
        vk_result = {"ok": True, "dry": True}
    else:
        vk_result = send_vk(message)

    update_state(component, fp, severity, ts)
    return {**entry, "sent": vk_result.get("ok", False), "vk": vk_result, "reason": reason}


def recover_incident(
    *,
    component: str,
    fingerprint: str = "",
    title: str = "",
    detail: str = "",
    url: str = "",
    who: str = "агент",
    dry: bool = False,
) -> dict:
    """Сообщить о восстановлении. Шлёт recovery только если был активный инцидент."""
    now = _now()
    ts = _ts_now()
    fp = fingerprint or make_fingerprint(component, f"recover|{component}")
    category = CATEGORY_BY_SEVERITY["recover"]
    send, reason = should_send(component, fp, "recover", ts)

    entry = {
        "ts": now,
        "component": component,
        "severity": "recover",
        "category": category,
        "fingerprint": fp,
        "title": title or f"{component}: восстановлено",
        "detail": detail,
        "url": url,
        "who": who,
        "notify": {"send": send, "reason": reason},
    }
    _append_line(INCIDENTS_FILE, entry)

    if send:
        message = format_vk(
            category=category,
            title=entry["title"],
            detail=detail,
            action="",
            recheck="ОК",
            url=url,
            who=who,
        )
        vk_result = vk_dry(message) if dry else send_vk(message)
        update_state(component, fp, "recover", ts)
        return {**entry, "sent": bool(vk_result.get("ok", True) or dry), "vk": vk_result, "reason": reason}

    resolve_state(component, fp)
    return {**entry, "sent": False, "reason": reason}


def emit_lead(
    *,
    component: str,
    title: str,
    detail: str = "",
    fingerprint: str = "",
    action: str = "",
    url: str = "",
    who: str = "агент",
    category: str = "lead",
    dry: bool = False,
) -> dict:
    """Эмитировать событие (лид/эскалация) — не дедуплицируется по quiet.

    category — ключ из CATEGORY_BY_SEVERITY (по умолчанию lead). Другие
    вызовы (ежедневная сводка) передают category="escalation", чтобы в VK
    шла категория «🟪 ЭСКАЛАЦИЯ», а не «ЛИД».
    """
    fp = fingerprint or make_fingerprint(component, f"{category}|{title}|{detail}")
    severity_key = category if category in CATEGORY_BY_SEVERITY else "lead"
    category_label = CATEGORY_BY_SEVERITY.get(category, CATEGORY_BY_SEVERITY["lead"])
    entry = {
        "ts": _now(),
        "component": component,
        "severity": severity_key,
        "category": category_label,
        "fingerprint": fp,
        "title": title,
        "detail": detail,
        "action": action,
        "url": url,
        "who": who,
    }
    _append_line(INCIDENTS_FILE, entry)
    message = format_vk(category=category, title=title, detail=detail, action=action, url=url, who=who)
    vk_result = vk_dry(message) if dry else send_vk(message)
    return {**entry, "sent": bool(vk_result.get("ok", True) or dry), "vk": vk_result}


def status(hours: int = 24) -> dict:
    """Сводка по реестру за последние N часов."""
    cutoff = time.time() - hours * 3600
    rows = []
    for r in _read_lines(INCIDENTS_FILE):
        try:
            ts = datetime.fromisoformat(r.get("ts", "")).timestamp()
        except Exception:
            continue
        if ts >= cutoff:
            rows.append(r)
    by_component: dict[str, dict] = {}
    for r in rows:
        c = r.get("component") or "?"
        b = by_component.setdefault(c, {"count": 0, "notified": 0, "severity": set()})
        b["count"] += 1
        if r.get("notify", {}).get("send"):
            b["notified"] += 1
        if r.get("severity"):
            b["severity"].add(r["severity"])
    summary = {
        k: {**v, "severity": sorted(v["severity"])}
        for k, v in by_component.items()
    }
    return {
        "at": _now(),
        "window_h": hours,
        "total": len(rows),
        "by_component": summary,
    }


def main() -> int:
    p = argparse.ArgumentParser(description="Единый оркестратор инцидентов (пирамида E1)")
    sub = p.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("report", help="зарегистрировать инцидент")
    r.add_argument("--component", required=True)
    r.add_argument("--severity", default="degradation",
                   choices=["down", "degradation", "escalation"])
    r.add_argument("--title", required=True)
    r.add_argument("--detail", default="")
    r.add_argument("--fingerprint", default="")
    r.add_argument("--action", default="")
    r.add_argument("--recheck", default="")
    r.add_argument("--url", default="")
    r.add_argument("--who", default="агент")
    r.add_argument("--dry", action="store_true")

    rec = sub.add_parser("recover", help="сообщить о восстановлении")
    rec.add_argument("--component", required=True)
    rec.add_argument("--fingerprint", default="")
    rec.add_argument("--title", default="")
    rec.add_argument("--detail", default="")
    rec.add_argument("--url", default="")
    rec.add_argument("--who", default="агент")
    rec.add_argument("--dry", action="store_true")

    l = sub.add_parser("emit", help="эмитировать событие (например, лид)")
    l.add_argument("--component", default="system")
    l.add_argument("--category", default="lead", choices=["lead", "escalation"])
    l.add_argument("--title", required=True)
    l.add_argument("--detail", default="")
    l.add_argument("--fingerprint", default="")
    l.add_argument("--action", default="")
    l.add_argument("--url", default="")
    l.add_argument("--who", default="агент")
    l.add_argument("--dry", action="store_true")

    st = sub.add_parser("status", help="сводка по реестру")
    st.add_argument("--hours", type=int, default=24)

    li = sub.add_parser("list", help="последние записи реестра")
    li.add_argument("--limit", type=int, default=20)

    args = p.parse_args()

    if args.cmd == "report":
        res = report_incident(
            component=args.component, severity=args.severity, title=args.title,
            detail=args.detail, fingerprint=args.fingerprint, action=args.action,
            recheck=args.recheck, url=args.url, who=args.who, dry=args.dry,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if args.cmd == "recover":
        res = recover_incident(
            component=args.component, fingerprint=args.fingerprint,
            title=args.title, detail=args.detail, url=args.url, who=args.who, dry=args.dry,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if args.cmd == "emit":
        res = emit_lead(
            component=args.component, title=args.title, detail=args.detail,
            fingerprint=args.fingerprint, action=args.action, url=args.url,
            who=args.who, category=args.category, dry=args.dry,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if args.cmd == "status":
        print(json.dumps(status(hours=args.hours), ensure_ascii=False, indent=2))
        return 0

    if args.cmd == "list":
        for row in reversed(_read_lines(INCIDENTS_FILE)[-args.limit:]):
            print(json.dumps(row, ensure_ascii=False))
        return 0

    p.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
