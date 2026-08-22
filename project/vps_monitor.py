#!/usr/bin/env python3
"""
vps_monitor.py — мониторинг VPS: диск, CPU/RAM, статус PostgreSQL и Nginx.

Запуск (cron, раз в час):
    0 * * * * /usr/bin/python3 /opt/ai-helper/project/vps_monitor.py >> /var/log/vps_monitor.log 2>&1

Что делает:
  1) Диск (df -h через shutil.disk_usage) — свободное место на "/".
  2) CPU/RAM через psutil (pip install psutil, уже в requirements.txt).
  3) Статус PostgreSQL и Nginx:
       - PostgreSQL — этот проект держит его в Docker (ai-helper-db),
         поэтому проверяем `docker inspect` контейнера, а не системный сервис.
       - Nginx — `systemctl is-active nginx` (nginx на хосте, не в Docker).
  4) Если RAM > порога (по умолчанию 90%) — сначала пробуем "очистку кэша"
     (drop page cache, безопасно и обратимо), и ЕСЛИ явно включён
     VPS_MONITOR_AUTORESTART=1 — перезапускаем контейнеры из
     VPS_MONITOR_RESTART_CONTAINERS.

     ВАЖНО: в задаче упоминался PM2, но в этом проекте процессы управляются
     Docker Compose (см. project/deploy/docker-compose.prod.yml), PM2 здесь
     не используется НИГДЕ — поэтому "перезапуск через PM2" заменён на
     `docker restart <container>`, реальный эквивалент для этого стека.
     Автоперезапуск контейнеров ПО УМОЛЧАНИЮ ВЫКЛЮЧЕН (только очистка кэша +
     алерт) — рестарт контейнеров обрывает активные запросы клиентов, это
     не должно происходить молча без явного согласия администратора.
  5) Присылает алерт через ЕДИНЫЙ оркестратор инцидентов (пирамида E1,
     VK-канал) ТОЛЬКО когда что-то не в порядке (RAM/диск в тревоге,
     Postgres/Nginx не отвечают) — не шлёт "всё ок" каждый час, чтобы
     не превращаться в спам. Telegram больше не используется.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

try:
    import psutil
except ImportError:
    print("psutil не установлен: pip install psutil (см. requirements.txt)", file=sys.stderr)
    sys.exit(1)

# --- Настройка (через .env / переменные окружения) --------------------------
RAM_THRESHOLD_PERCENT = float(os.environ.get("VPS_MONITOR_RAM_THRESHOLD", "90"))
DISK_THRESHOLD_PERCENT = float(os.environ.get("VPS_MONITOR_DISK_THRESHOLD", "90"))
AUTORESTART_ENABLED = os.environ.get("VPS_MONITOR_AUTORESTART", "0") == "1"
RESTART_CONTAINERS = [
    c.strip()
    for c in os.environ.get("VPS_MONITOR_RESTART_CONTAINERS", "").split(",")
    if c.strip()
]
POSTGRES_CONTAINER = os.environ.get("VPS_MONITOR_POSTGRES_CONTAINER", "ai-helper-db")

# Единый оркестратор инцидентов (пирамида E1) — дедуп + единый VK-канал.
ORCHESTRATOR = Path(__file__).resolve().parent / "incident_orchestrator.py"


def send_orchestrator(message: str, problems: list[str]) -> dict:
    """Зарегистрировать проблему через единый оркестратор (VK-канал).

    severity: down если nginx/postgres не в порядке (критично), иначе degradation.
    fingerprint стабилен на набор проблем — оркестратор гасит повторы.
    ORCH_DRY=1 — режим dry-run (без реальной отправки).
    """
    critical = any("nginx" in p or "postgres" in p for p in problems)
    severity = "down" if critical else "degradation"
    fp = "vps:" + ",".join(sorted(problems))
    cmd = [
        sys.executable, str(ORCHESTRATOR), "report",
        "--component", "vps",
        "--severity", severity,
        "--title", "Проблема на VPS (ресурсы/сервисы)",
        "--detail", message,
        "--fingerprint", fp,
        "--who", "vps_monitor",
    ]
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


def check_disk(path: str = "/") -> dict:
    total, used, free = shutil.disk_usage(path)
    return {
        "total_gb": round(total / 1024**3, 1),
        "used_gb": round(used / 1024**3, 1),
        "free_gb": round(free / 1024**3, 1),
        "used_percent": round(used / total * 100, 1),
    }


def check_cpu_ram() -> dict:
    # interval=1 — короткая честная выборка загрузки CPU (не instant 0%/100%
    # выброс, который бывает без интервала).
    cpu_percent = psutil.cpu_percent(interval=1)
    mem = psutil.virtual_memory()
    return {
        "cpu_percent": cpu_percent,
        "cpu_cores": psutil.cpu_count(logical=True),
        "ram_total_gb": round(mem.total / 1024**3, 1),
        "ram_used_gb": round((mem.total - mem.available) / 1024**3, 1),
        "ram_percent": mem.percent,
    }


def check_nginx() -> str:
    try:
        out = subprocess.run(
            ["systemctl", "is-active", "nginx"], capture_output=True, text=True, timeout=5
        )
        return out.stdout.strip() or "unknown"
    except Exception as exc:
        return f"error: {exc}"


def check_postgres(container: str) -> str:
    """PostgreSQL живёт в Docker, поэтому проверяем контейнер, а не systemd."""
    try:
        out = subprocess.run(
            ["docker", "inspect", "--format", "{{.State.Status}} ({{.State.Health.Status}})", container],
            capture_output=True, text=True, timeout=10,
        )
        if out.returncode != 0:
            return f"не найден контейнер '{container}'"
        return out.stdout.strip()
    except FileNotFoundError:
        return "docker CLI недоступен"
    except Exception as exc:
        return f"error: {exc}"


def drop_page_cache() -> bool:
    """Безопасная, обратимая "очистка кэша" — освобождает страничный кэш ОС
    (не трогает память самих процессов/контейнеров). Требует root."""
    try:
        subprocess.run(["sync"], check=True, timeout=10)
        with open("/proc/sys/vm/drop_caches", "w") as f:
            f.write("3\n")
        return True
    except Exception as exc:
        print(f"[drop_page_cache] не получилось: {exc}", file=sys.stderr)
        return False


def restart_containers(names: list[str]) -> dict:
    results = {}
    for name in names:
        try:
            out = subprocess.run(["docker", "restart", name], capture_output=True, text=True, timeout=60)
            results[name] = "ok" if out.returncode == 0 else out.stderr.strip()[:200]
        except Exception as exc:
            results[name] = str(exc)
    return results


def main() -> None:
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    disk = check_disk("/")
    res = check_cpu_ram()
    nginx_status = check_nginx()
    pg_status = check_postgres(POSTGRES_CONTAINER)

    problems = []
    if res["ram_percent"] > RAM_THRESHOLD_PERCENT:
        problems.append(f"RAM {res['ram_percent']}% > порога {RAM_THRESHOLD_PERCENT}%")
    if disk["used_percent"] > DISK_THRESHOLD_PERCENT:
        problems.append(f"диск {disk['used_percent']}% > порога {DISK_THRESHOLD_PERCENT}%")
    if nginx_status != "active":
        problems.append(f"nginx не активен ({nginx_status})")
    if "running" not in pg_status and "healthy" not in pg_status:
        problems.append(f"postgres в подозрительном статусе ({pg_status})")

    print(f"[{now}] CPU {res['cpu_percent']}% · RAM {res['ram_percent']}% "
          f"({res['ram_used_gb']}/{res['ram_total_gb']} ГБ) · Диск {disk['used_percent']}% "
          f"({disk['used_gb']}/{disk['total_gb']} ГБ) · nginx={nginx_status} · postgres={pg_status}")

    remediation_lines = []
    if res["ram_percent"] > RAM_THRESHOLD_PERCENT:
        cache_ok = drop_page_cache()
        remediation_lines.append(f"Очистка кэша страниц: {'выполнена' if cache_ok else 'не удалась'}")
        if AUTORESTART_ENABLED and RESTART_CONTAINERS:
            restart_results = restart_containers(RESTART_CONTAINERS)
            remediation_lines.append(f"Перезапуск контейнеров: {restart_results}")
        elif RESTART_CONTAINERS:
            remediation_lines.append(
                "Автоперезапуск контейнеров ВЫКЛЮЧЕН (VPS_MONITOR_AUTORESTART!=1) — "
                "только очистка кэша и алерт."
            )

    if problems:
        report = (
            f"🚨 Внимание! Проблема на VPS ({now})\n\n"
            f"{'; '.join(problems)}\n\n"
            f"CPU: {res['cpu_percent']}% ({res['cpu_cores']} ядер)\n"
            f"RAM: {res['ram_percent']}% ({res['ram_used_gb']}/{res['ram_total_gb']} ГБ)\n"
            f"Диск: {disk['used_percent']}% ({disk['used_gb']}/{disk['total_gb']} ГБ)\n"
            f"nginx: {nginx_status}\n"
            f"postgres: {pg_status}\n"
        )
        if remediation_lines:
            report += "\n" + "\n".join(remediation_lines)
        send_orchestrator(report, problems)


if __name__ == "__main__":
    main()
