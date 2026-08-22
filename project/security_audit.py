#!/usr/bin/env python3
"""
security_audit.py — READ-ONLY аудит уязвимостей сервера (Этап E4).

Собирает «безопасный» снапшот БЕЗ изменений системы:
  1) Открытые LISTEN-порты (`ss -tlnp`) — что смотрит наружу (0.0.0.0/*).
  2) Права на .env файлы — не должны быть world-readable (chmod 600/640).
  3) SSH-конфиг (sshd_config) — PermitRootLogin / PasswordAuthentication.
  4) Docker daemon — не должен слушать TCP (только unix-сокет).
  5) SSL-сертификаты доменов — сколько дней до истечения.
  6) Docker-контейнеры, привязанные к наружным портам.

Далее весь анализ делает DeepSeek (как в ops_advisor): по снапшоту он решает,
что является РЕАЛЬНОЙ уязвимостью (P0/P1), а что — норма/шум. Только реальные
проблемы регистрируются через ЕДИНЫЙ оркестратор инцидентов (component=security),
который сам решает по анти-спаму и шлёт в VK единым каналом.

Запуск:
  python3 security_audit.py             # только анализ, без уведомления
  python3 security_audit.py --notify    # анализ + регистрация реальных проблем
  ORCH_DRY=1 python3 security_audit.py --notify   # dry-run (без VK)

Переменные окружения (.env):
  DEEPSEEK_API_KEY, DEEPSEEK_MODEL
  SECURITY_AUDIT_NOTIFY=1              — уведомлять по умолчанию
  SECURITY_AUDIT_NOTIFY_ON_PROBLEMS=1  — слать ТОЛЬКО реальные P0/P1 (анти-спам)
  SECURITY_AUDIT_ENV_FILES=...         — дополнительные .env-файлы через запятую

Cron (каждые 6 часов), пример:
  0 */6 * * * cd /opt/ai-helper/project && SECURITY_AUDIT_NOTIFY=1 SECURITY_AUDIT_NOTIFY_ON_PROBLEMS=1 \
      /usr/bin/python3 security_audit.py --notify >> /var/log/ai-helper/security_audit.log 2>&1
"""
from __future__ import annotations

import json
import os
import socket
import ssl
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

# project/ в PYTHONPATH — чтобы импортировать утилиты ops_advisor (как support_agent).
_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from ops_advisor import _deepseek_think, _load_env  # noqa: E402

_load_env(_ROOT / ".env")

DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
AUDIT_LOG_FILE = DATA_DIR / "security_audit.log"
# Единый оркестратор инцидентов (пирамида E1): дедуп + единый VK-канал.
ORCHESTRATOR = _ROOT / "incident_orchestrator.py"

# Домены для проверки SSL
SSL_DOMAINS = ["5mb2.ru", "neobrain.site", "utro.neobrain.site"]
# Порог «истекает скоро» (дней)
SSL_WARN_DAYS = int(os.environ.get("SECURITY_AUDIT_SSL_WARN_DAYS", "21"))
# Права, хуже которых на .env считаем уязвимостью (напр. 0o644 world-readable)
ENV_MAX_MODE = int(os.environ.get("SECURITY_AUDIT_ENV_MAX_MODE", "640"), 8)


# --- Сбор фактов (read-only) ---------------------------------------------------
def _run(cmd: List[str], timeout: float = 15.0) -> str:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return (p.stdout or "") + ("\n" + p.stderr if p.stderr else "")
    except Exception as exc:
        return f"error: {exc}"


def _listening_ports() -> List[Dict[str, str]]:
    """Открытые LISTEN-порты (ss -tlnp) — что и как слушается."""
    raw = _run(["ss", "-tlnp"])
    rows: List[Dict[str, str]] = []
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("State") or "LISTEN" not in line:
            continue
        parts = line.split()
        if len(parts) < 5:
            continue
        local = parts[3]  # 0.0.0.0:80 / [::]:22 / 127.0.0.1:8502
        proc = " ".join(parts[5:]) if len(parts) > 5 else ""
        exposed = local.startswith(("0.0.0.0:", "[::]:")) or local.startswith("*:")
        rows.append({
            "local": local,
            "exposed": "да" if exposed else "нет",
            "proc": proc,
        })
    return rows


def _env_files_modes() -> List[Dict[str, Any]]:
    """Права на .env файлы — world-readable (группа/другие могут читать) = риск."""
    candidates: List[Path] = []
    for p in (_ROOT / ".env", Path("/opt/ai-helper/.env"),
              Path("/opt/vk-listener/.env"), Path("/root/.env")):
        if p.is_file():
            candidates.append(p)
    extra = os.environ.get("SECURITY_AUDIT_ENV_FILES", "")
    for e in [x.strip() for x in extra.split(",") if x.strip()]:
        candidates.append(Path(e))
    rows: List[Dict[str, Any]] = []
    for p in candidates:
        try:
            mode = p.stat().st_mode & 0o777
            rows.append({
                "path": str(p),
                "mode": oct(mode),
                "risky": mode > ENV_MAX_MODE,
                "owner": p.stat().st_uid,
            })
        except OSError as exc:
            rows.append({"path": str(p), "error": str(exc)})
    return rows


def _ssh_config() -> Dict[str, str]:
    """Ключевые директивы SSH (read-only) — эффективные значения.

    Приоритет — `sshd -T`: он учитывает Include /etc/ssh/sshd_config.d/*.conf
    и применяет дефолты, т.е. даёт РЕАЛЬНУЮ конфигурацию (иначе «не задано»
    превращается в ложноположительный [P1]). Фолбэк — grep по sshd_config.
    """
    out: Dict[str, str] = {}
    keys = ("PermitRootLogin", "PasswordAuthentication", "PubkeyAuthentication",
            "PermitEmptyPasswords", "Port", "AllowUsers")
    try:
        raw = _run(["sshd", "-T"], timeout=15)
        found = False
        for line in raw.splitlines():
            line = line.strip()
            if not line or " " not in line:
                continue
            k, _, v = line.partition(" ")
            # sshd -T выводит ключи в нижнем регистре без пробелов (например
            # permitrootlogin, passwordauthentication). Матчим по нормализации.
            for key in keys:
                if k.lower().replace(" ", "") == key.lower():
                    out[key] = v.strip()
                    found = True
        if found:
            return out or {"error": "sshd -T не вернул значений"}
    except Exception as exc:  # noqa: BLE001
        out["error_sshd_T"] = str(exc)[:120]

    # Фолбэк: grep по файлам (учёт Include).
    cfg_path = "/etc/ssh/sshd_config"
    try:
        cfg = Path(cfg_path).read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        return {"error": f"{cfg_path}: {exc}"}
    # подключаем *.conf из Include-каталогов (последние побеждают).
    # Пример Include: "/etc/ssh/sshd_config.d/*.conf" → glob по dir/*.conf.
    import re as _re
    inc = _re.findall(r"^\s*Include\s+(\S+)", cfg, _re.M)
    paths: List[Path] = []
    for pat in inc:
        p = Path(pat)
        base = p.parent if str(p.parent) != "." else Path(cfg_path).parent
        if str(base).startswith("/"):
            for gl in base.glob(p.name) if "*" in p.name or "?" in p.name else [base / p.name]:
                if gl.is_file():
                    paths.append(gl)
        else:
            for gl in Path(cfg_path).parent.glob(pat):
                if gl.is_file():
                    paths.append(gl)
    for key in keys:
        m = None
        for src in [Path(cfg_path)] + sorted(paths):
            try:
                lines = src.read_text(encoding="utf-8", errors="replace").splitlines()
            except OSError:
                continue
            for ln in lines:
                s = ln.strip()
                if s and not s.startswith("#") and s.split()[0] == key:
                    m = s.split(None, 1)[1].strip()
        out[key] = m if m else "(не задано)"
    return out


def _docker_daemon_tcp() -> List[str]:
    """Docker daemon на TCP (помимо unix-сокета) = риск удалённого управления."""
    daemon_json = Path("/etc/docker/daemon.json")
    if not daemon_json.is_file():
        return []
    try:
        data = json.loads(daemon_json.read_text(encoding="utf-8"))
    except Exception:
        return []
    hosts = data.get("hosts") or []
    return [h for h in hosts if isinstance(h, str) and "tcp://" in h.lower()]


def _docker_exposed_ports() -> List[Dict[str, str]]:
    """Контейнеры, привязанные к наружным портам (0.0.0.0)."""
    raw = _run(["docker", "ps", "--format", "{{.Names}}\t{{.Ports}}"])
    rows: List[Dict[str, str]] = []
    for line in raw.splitlines():
        line = line.strip()
        if not line or "\t" not in line:
            continue
        name, ports = line.split("\t", 1)
        exposed = [p for p in ports.split(",") if "0.0.0.0:" in p or "*:" in p]
        if exposed:
            rows.append({"name": name, "ports": ", ".join(exposed)})
    return rows


def _local_cert_days_left(host: str) -> Optional[int]:
    """Срок локального letsencrypt сертификата по файлам (без сети).

    Надёжнее сетевой проверки: если HTTPS наружу не проброшен (443 закрыт
    firewall/провайдером), но nginx локально работает и cert-файлы валидны —
    сертификат НЕ является уязвимостью.
    """
    cert = Path(f"/etc/letsencrypt/live/{host}/fullchain.pem")
    if not cert.is_file():
        return None
    try:
        out = _run(["openssl", "x509", "-in", str(cert), "-noout", "-enddate"], timeout=15)
        for line in out.splitlines():
            if line.startswith("notAfter="):
                na = line.split("=", 1)[1].strip().replace(" GMT", "")
                not_after = datetime.strptime(na, "%b %d %H:%M:%S %Y")
                return (not_after - datetime.utcnow()).days
    except Exception:
        return None
    return None


def _ssl_days_left(host: str) -> Dict[str, Any]:
    # 1) Локальные letsencrypt файлы — точный срок без зависимости от сети.
    local = _local_cert_days_left(host)
    if local is not None:
        return {"domain": host, "days": local, "source": "letsencrypt"}
    # 2) Фолбэк: сетевая проверка (домен:443) — только если нет локальных файлов.
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with ctx.wrap_socket(socket.socket(), server_hostname=host) as sock:
            sock.settimeout(8)
            sock.connect((host, 443))
            cert = sock.getpeercert()
        if not cert or "notAfter" not in cert:
            return {"domain": host, "days": None, "error": "нет notAfter"}
        na = cert["notAfter"].replace(" GMT", "")
        not_after = datetime.strptime(na, "%b %d %H:%M:%S %Y")
        days = (not_after - datetime.utcnow()).days
        return {"domain": host, "days": days, "source": "network"}
    except Exception as exc:
        return {"domain": host, "days": None, "error": str(exc)[:200]}


def _external_http_status(host: str) -> Dict[str, str]:
    """Внешняя доступность домена по HTTP/HTTPS (read-only curl).

    Код 000 = соединение не прошло (firewall/провайдер не пускает 80/443 наружу).
    Это отдельная от SSL-срока деградация: сертификат валиден, но сайт наружу
    не отдаётся.
    """
    out: Dict[str, str] = {"domain": host}
    for scheme in ("https", "http"):
        raw = _run(
            ["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}",
             "--max-time", "8", f"{scheme}://{host}/"],
            timeout=15,
        ).strip()
        code = raw.splitlines()[-1].strip() if raw.splitlines() else "000"
        out[f"{scheme}_code"] = code if code.isdigit() else "ERR"
    return out


def _collect_snapshot() -> Dict[str, Any]:
    return {
        "ts": datetime.now(timezone.utc).isoformat(),
        "listening_ports": _listening_ports(),
        "env_files": _env_files_modes(),
        "ssh_config": _ssh_config(),
        "docker_daemon_tcp": _docker_daemon_tcp(),
        "docker_exposed": _docker_exposed_ports(),
        "ssl": [_ssl_days_left(d) for d in SSL_DOMAINS],
        "external": [_external_http_status(d) for d in SSL_DOMAINS],
    }


# --- Промпт --------------------------------------------------------------------
SYSTEM_PROMPT = """Ты — AI-агент по безопасности сервера AI Helper (READ-ONLY аудит).
Тебе дают «безопасный» снапшот: открытые порты, права на .env, SSH-конфиг,
docker-сокет, SSL-сертификаты. Ты НЕ выполняешь изменений — только оцениваешь.

Оценивай СТРОГО по фактам снапшота, не выдумывай. Отличай норму от риска:
- открытые порты 80/443/22 наружу — это НОРМА для веб-сервера (не уязвимость).
- .env с mode 0644/0666 (world-readable) — РЕАЛЬНЫЙ риск (ключи/токены).
- sshd PermitRootLogin yes + PasswordAuthentication yes — риск.
- docker daemon на tcp:// (не unix) — критичный риск.
- SSL меньше 21 дня до истечения — риск деградации.
- Внешняя доступность: http_code/https_code = 000 или ERR значит сайт НЕ отдаётся
  наружу (firewall/провайдер не пускает 80/443) — РЕАЛЬНАЯ деградация экосистемы
  (P1), даже если локально nginx работает и SSL-файлы валидны.

Формат ответа (строго):
1) РЕЗЮМЕ — 2-3 строки: что безопасно, что под угрозой.
2) УЯЗВИМОСТИ — список с приоритетом:
   [P0] критично (данные/ключи под угрозой, удалённый доступ)
   [P1] важно (риск деградации, требует внимания скоро)
   [P2] улучшение (рекомендация, не срочно)
   Для каждой: факт из снапшота → почему риск → read-only команда для проверки →
   предложение фикса с пометкой «нужно подтверждение человека».
3) ИТОГ — одна строка: что сделать первым делом.

Правила:
- Если всё ок — так и скажи кратко (P2-идеи допустимы, без воды).
- Не предлагай платить, менять пароли/ключи в лоб, удалять данные.
- Пиши по-русски, компактно, без markdown (только текст и переносы строк)."""


# --- Отправка через оркестратор ------------------------------------------------
def _notify_via_orchestrator(message: str) -> Dict[str, Any]:
    """Зарегистрировать уязвимость в оркестраторе (component=security, VK-канал)."""
    severity = "down" if "[P0]" in message else "degradation"
    cmd = [
        sys.executable, str(ORCHESTRATOR), "report",
        "--component", "security",
        "--severity", severity,
        "--title", "🔐 Безопасность: найдена уязвимость",
        "--detail", message[:3900],
        "--fingerprint", "security:audit",
        "--who", "security_audit",
    ]
    if os.environ.get("ORCH_DRY", "0").strip().lower() in {"1", "true", "yes"}:
        cmd.append("--dry")
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        out = (p.stdout or "") + "\n" + (p.stderr or "")
        start = out.find("{")
        end = out.rfind("}")
        data: Dict[str, Any] = {}
        if start != -1 and end > start:
            try:
                data = json.loads(out[start:end + 1])
            except json.JSONDecodeError:
                data = {}
        if not data:
            data = {"ok": False, "error": (p.stderr or "пустой ответ оркестратора").strip()[:300]}
        return {**data, "severity": severity}
    except Exception as exc:
        print(f"[security_audit] оркестратор недоступен: {exc}")
        return {"ok": False, "error": str(exc)[:300]}


# --- Логирование ---------------------------------------------------------------
def _log(msg: str) -> None:
    try:
        AUDIT_LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(AUDIT_LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now(timezone.utc).isoformat()} {msg}\n")
    except Exception:
        pass


def _build_audit_text(snapshot: Dict[str, Any]) -> str:
    parts: List[str] = []
    parts.append(f"Время снапшота: {snapshot.get('ts')}")
    ports = snapshot.get("listening_ports") or []
    parts.append(f"LISTEN-порты ({len(ports)}):")
    parts.append(json.dumps(ports, ensure_ascii=False)[:3000])
    parts.append("Права .env:")
    parts.append(json.dumps(snapshot.get("env_files") or [], ensure_ascii=False))
    parts.append("SSH-конфиг:")
    parts.append(json.dumps(snapshot.get("ssh_config") or {}, ensure_ascii=False))
    parts.append("Docker daemon на TCP: " + json.dumps(snapshot.get("docker_daemon_tcp") or []))
    parts.append("Docker наружные порты:")
    parts.append(json.dumps(snapshot.get("docker_exposed") or [], ensure_ascii=False)[:2000])
    parts.append("SSL-сертификаты:")
    parts.append(json.dumps(snapshot.get("ssl") or [], ensure_ascii=False))
    parts.append("Внешняя доступность (curl http/https):")
    parts.append(json.dumps(snapshot.get("external") or [], ensure_ascii=False))
    return "\n".join(parts)


def _has_problem_markers(text: str) -> bool:
    return "[P0]" in text or "[P1]" in text


def run_audit(*, notify: bool = False) -> Dict[str, Any]:
    notify = notify or os.environ.get("SECURITY_AUDIT_NOTIFY", "0").strip().lower() in {"1", "true", "yes"}
    notify_on_problems = os.environ.get("SECURITY_AUDIT_NOTIFY_ON_PROBLEMS", "0").strip().lower() in {"1", "true", "yes"}
    _log(f"start notify={notify} notify_on_problems={notify_on_problems}")

    snapshot = _collect_snapshot()
    analysis = _deepseek_think(SYSTEM_PROMPT, _build_audit_text(snapshot))

    result: Dict[str, Any] = {
        "ts": snapshot.get("ts"),
        "snapshot": snapshot,
        "llm": {"ok": analysis.get("ok"), "model": analysis.get("model"), "error": analysis.get("error")},
        "advice": analysis.get("text", "") if analysis.get("ok") else "",
        "notify": None,
    }

    if notify and analysis.get("ok"):
        if notify_on_problems and not _has_problem_markers(result["advice"]):
            result["notify"] = {"ok": False, "skipped": True, "reason": "нет [P0]/[P1] — реальных уязвимостей не найдено"}
        else:
            result["notify"] = _notify_via_orchestrator(result["advice"])
    elif notify:
        result["notify"] = {"ok": False, "skipped": True, "reason": "LLM не ответил — не шлём пустое"}

    _log(f"done ok={analysis.get('ok')} notify={result['notify']}")
    return result


def main() -> int:
    import argparse
    p = argparse.ArgumentParser(description="Аудит уязвимостей сервера (read-only, анализ через DeepSeek)")
    p.add_argument("--notify", action="store_true", help="зарегистрировать реальные уязвимости через оркестратор")
    p.add_argument("--json", action="store_true", help="вывод результата JSON")
    args = p.parse_args()

    result = run_audit(notify=args.notify)

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print("=" * 60)
        if result.get("llm", {}).get("error"):
            print("Ошибка LLM:", result["llm"]["error"])
        else:
            print(result.get("advice", ""))
        print("=" * 60)
        print("Уведомление (оркестратор):", json.dumps(result.get("notify"), ensure_ascii=False))
    return 0 if result.get("llm", {}).get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
