#!/usr/bin/env python3
"""
daily_report.py — ежедневная сводка в VK (§ «Автодеплой и Git-интеграция»).

Собирает за прошедшие 24 часа:
  1) Uptime VPS за сутки (в процентах) — из /proc/uptime (аптайм ядра).
  2) Средняя нагрузка CPU/RAM — накопление в ~/.ai-helper/metrics.jsonl
     (vps_monitor и/или этот скрипт пишут замеры каждый час; здесь усредняем).
  3) Количество ошибок 5xx по логам Nginx (access.log).
  4) Сколько токенов ИИ потрачено за сутки (TokenLog в БД neobrain).

Канал отправки — единый оркестратор (incident_orchestrator.py emit),
который в свою очередь шлёт в VK через neobrain-web /app/src/vk.js sendAdminAlert.

Запуск (cron, ежедневно в 09:00):
    0 9 * * * /usr/bin/python3 /opt/ai-helper/project/daily_report.py \
        >> /var/log/ai-helper/daily_report.log 2>&1

ORCH_DRY=1 — режим dry-run (печатает сообщение, не шлёт).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    import psutil
except ImportError:
    print("psutil не установлен", file=sys.stderr)
    sys.exit(1)

_DAY = 24 * 3600
_ROUND = 2

# --- Куда писать метрики (замеры каждый час) ----------------------------------
DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
METRICS_FILE = DATA_DIR / "metrics.jsonl"

# Лог nginx (access). Настраивается через NGINX_ACCESS_LOG.
NGINX_ACCESS_LOG = Path(os.environ.get("NGINX_ACCESS_LOG", "/var/log/nginx/access.log"))

ORCHESTRATOR = Path(__file__).resolve().parent / "incident_orchestrator.py"


# --- Метрики ------------------------------------------------------------------
def uptime_percent() -> float:
    """Аптайм ядра за сутки. /proc/uptime — секунды с момента загрузки.

    Проценты: если uptime >= суток → 100%. Если меньше — доля суток.
    Это не «аптайм сервиса», а доступность VPS (ядро не перезагружалось).
    """
    try:
        raw = Path("/proc/uptime").read_text().split()
        up_sec = float(raw[0])
        return round(min(100.0, up_sec / _DAY * 100), _ROUND)
    except Exception as exc:
        return round(100.0, _ROUND)  # если не прочитали — считаем 100% (нет данных о сбое)


def load_metrics(hours: int = 24) -> list[dict]:
    """Читаем накопленные замеры CPU/RAM/диск из metrics.jsonl за окно."""
    cutoff = time.time() - hours * 3600
    rows = []
    if not METRICS_FILE.is_file():
        return rows
    for line in METRICS_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if row.get("ts", 0) >= cutoff:
            rows.append(row)
    return rows


def avg_metrics(rows: list[dict]) -> dict:
    """Усредняем CPU %, RAM % и диск % (если есть) за окно."""
    if not rows:
        return {"cpu_percent": None, "ram_percent": None, "disk_percent": None, "samples": 0}
    cpu = [r["cpu_percent"] for r in rows if r.get("cpu_percent") is not None]
    ram = [r["ram_percent"] for r in rows if r.get("ram_percent") is not None]
    disk = [r["disk_percent"] for r in rows if r.get("disk_percent") is not None]
    return {
        "cpu_percent": round(sum(cpu) / len(cpu), _ROUND) if cpu else None,
        "ram_percent": round(sum(ram) / len(ram), _ROUND) if ram else None,
        "disk_percent": round(sum(disk) / len(disk), _ROUND) if disk else None,
        "samples": len(rows),
    }


def record_metrics_now() -> None:
    """Пишем текущий замер (чтобы не зависеть только от vps_monitor)."""
    cpu = psutil.cpu_percent(interval=1)
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with METRICS_FILE.open("a", encoding="utf-8") as f:
        f.write(json.dumps({
            "ts": time.time(),
            "cpu_percent": cpu,
            "ram_percent": mem.percent,
            "disk_percent": round(disk.used / disk.total * 100, 1),
        }, ensure_ascii=False) + "\n")


def nginx_5xx_last24h() -> int:
    """Считаем ответы 5xx за последние 24 часа из access.log nginx."""
    if not NGINX_ACCESS_LOG.is_file():
        return 0
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    prefix = cutoff.strftime("%d/%b/%Y:%H:%M")
    count = 0
    try:
        with NGINX_ACCESS_LOG.open("r", encoding="utf-8", errors="replace") as f:
            for line in f:
                # Стандартный combined-формат: 1.2.3.4 - - [30/Aug/2026:16:00:00 +0000] "GET / HTTP/1.1" 200 1234 ...
                if "[" not in line:
                    continue
                try:
                    ts_part = line[line.index("[") + 1:line.index("]")]
                    # Сравниваем строково: 'd/b/Y:H:M' — лекс. сравнение корректно для fixed-формата
                    if ts_part < prefix:
                        continue
                except ValueError:
                    continue
                parts = line.split('"')
                if len(parts) < 3:
                    continue
                status = parts[2].strip().split()[0] if parts[2].strip() else ""
                if status.startswith("5"):
                    count += 1
    except Exception:
        return 0
    return count


def token_usage(hours: int = 24) -> dict:
    """Сумма prompt/output-токенов и расход из token_logs (БД neobrain).

    ВАЖНО: физическая таблица называется token_logs (snake_case), а не
    "TokenLog" (Prisma-модель). Выполняется через docker exec в ai-helper-db.
    Если за указанное окно записей нет — возвращаем нули (сводка честно
    покажет «0», т.к. за сутки расходов действительно не было).
    """
    sql = (
        "SELECT COALESCE(SUM(\"promptTokens\"),0), COALESCE(SUM(\"outputTokens\"),0), "
        "COALESCE(SUM(\"costRub\"),0) FROM token_logs "
        f"WHERE \"createdAt\" >= now() - interval '{hours} hours';"
    )
    try:
        p = subprocess.run(
            ["docker", "exec", "ai-helper-db", "sh", "-c",
             f'psql -U "$POSTGRES_USER" -d neobrain -tAc "{sql}"'],
            capture_output=True, text=True, timeout=30,
        )
        if p.returncode != 0:
            return {"prompt": 0, "output": 0, "total": 0, "rub": 0.0}
        parts = p.stdout.strip().split("|")
        if len(parts) != 3:
            return {"prompt": 0, "output": 0, "total": 0, "rub": 0.0}
        prompt, output, rub = (int(float(parts[0])), int(float(parts[1])), float(parts[2]))
        return {"prompt": prompt, "output": output, "total": prompt + output, "rub": round(rub, 2)}
    except Exception:
        return {"prompt": 0, "output": 0, "total": 0, "rub": 0.0}


# --- Формат и отправка ---------------------------------------------------------
def build_message(uptime: float, avg: dict, fivexx: int, tokens: dict, incidents_total: int) -> str:
    lines = [
        "📊 Сводка за сутки (NeoBrain)",
        "",
        f"🟢 Uptime VPS: {uptime:.0f}%",
        f"⚙️ Средний CPU: {avg['cpu_percent'] if avg['cpu_percent'] is not None else '—'}% "
        f"(замеров: {avg['samples']})",
        f"🧠 Средний RAM: {avg['ram_percent'] if avg['ram_percent'] is not None else '—'}%",
        f"💾 Диск (сейчас): {avg['disk_percent'] if avg['disk_percent'] is not None else '—'}%",
        f"🔴 Ошибки 5xx (nginx): {fivexx}",
        f"🤖 Токены ИИ за сутки: {tokens['total']:,} "
        f"(вход {tokens['prompt']:,} / выход {tokens['output']:,}, ≈{tokens['rub']:.2f} ₽)",
        f"⚠️ Инцидентов за 24ч: {incidents_total}",
    ]
    return "\n".join(lines)


def incidents_last24h() -> int:
    """Сколько инцидентов зарегистрировано за 24 часа (реестр оркестратора)."""
    incidents = DATA_DIR / "incidents.jsonl"
    if not incidents.is_file():
        return 0
    cutoff = time.time() - _DAY
    count = 0
    for line in incidents.read_text(encoding="utf-8").splitlines():
        try:
            row = json.loads(line)
            ts = datetime.fromisoformat(row.get("ts", "")).timestamp()
        except Exception:
            continue
        if ts >= cutoff and row.get("severity") in {"down", "degradation", "escalation"}:
            count += 1
    return count


def notify_vk(message: str, dry: bool = False) -> dict:
    """Отправить в VK через оркестратор (emit, без дедупа, категория «эскалация»).

    emit не дедуплицирует (quiet=0). Текст идёт в detail; title короткий.
    """
    cmd = [
        sys.executable, str(ORCHESTRATOR), "emit",
        "--component", "daily-report",
        "--category", "escalation",
        "--title", "📊 Ежедневная сводка",
        "--detail", message,
        "--who", "daily_report",
    ]
    if dry:
        cmd.append("--dry")
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        out = (p.stdout or "") + "\n" + (p.stderr or "")
        start, end = out.find("{"), out.rfind("}")
        if start != -1 and end > start:
            return json.loads(out[start:end + 1])
        return {"ok": p.returncode == 0, "raw": out[:400]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:300]}


def main() -> int:
    # Сначала пишем свежий замер (чтобы среднее было по актуальному часу).
    record_metrics_now()

    uptime = uptime_percent()
    rows = load_metrics(hours=24)
    avg = avg_metrics(rows)
    fivexx = nginx_5xx_last24h()
    tokens = token_usage(hours=24)
    inc_total = incidents_last24h()

    message = build_message(uptime, avg, fivexx, tokens, inc_total)
    print("--- DAILY REPORT (dry) ---" if os.environ.get("ORCH_DRY", "0") in {"1", "true", "yes"} else "--- SEND ---")
    print(message)

    dry = os.environ.get("ORCH_DRY", "0") in {"1", "true", "yes"}
    res = notify_vk(message, dry=dry)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if (res.get("ok") or dry) else 1


if __name__ == "__main__":
    sys.exit(main())
