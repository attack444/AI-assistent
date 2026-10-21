#!/usr/bin/env python3
"""visits.py — считает посещения клиентских сайтов из nginx clients.log.

Логика:
  - Читает /var/log/nginx/clients.log (формат client_visits: $host $ip [$time_local] "$request" $status $bytes)
  - Фильтрует: 2xx/3xx, не локальные IP (127.0.0.1, 172.17.*)
  - Уникальные IP = одно посещение
  - HSET visits:<projectId> today <count> week <count> updated <ts>
"""
import datetime
import os
import pathlib
import re
import subprocess
import sys

LOG = "/var/log/nginx/clients.log"
REDIS = "ai-helper-redis"
VISITS_LOG = "/var/log/ai-helper/visits.log"

# Регулярка для парсинга: host ip [time] "request" status bytes
LINE_RE = re.compile(r'^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+"([^"]*)"\s+(\d{3})\s+(\d+)')

def log(msg):
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)
    try:
        with open(VISITS_LOG, "a") as f:
            f.write(f"[{ts}] {msg}\n")
    except Exception:
        pass

def load_slug_map():
    """slug.neobrain.site → projectId"""
    try:
        out = subprocess.check_output([
            "docker", "exec", "ai-helper-db", "psql", "-U", "aihelper",
            "-d", "neobrain", "-t", "-A", "-c",
            "SELECT slug, id FROM projects WHERE slug IS NOT NULL;"
        ], text=True, timeout=10).strip()
    except subprocess.CalledProcessError as e:
        log(f"ERROR psql: {e}")
        return {}

    mapping = {}
    for line in out.split("\n"):
        if "|" in line:
            slug, pid = line.split("|", 1)
            mapping[f"{slug.strip()}.neobrain.site"] = pid.strip()
    return mapping

def get_redis_password():
    for envf in ["/opt/ai-helper/project/.env", "/opt/ai-helper/neobrain/.env"]:
        try:
            with open(envf) as f:
                for line in f:
                    if line.startswith("REDIS_PASSWORD="):
                        v = line.split("=", 1)[1].strip()
                        if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
                            v = v[1:-1]
                        return v
        except FileNotFoundError:
            continue
    return ""

def main():
    if not os.path.exists(LOG):
        log(f"INFO: {LOG} не существует — нечего считать")
        return 0

    slug_map = load_slug_map()
    if not slug_map:
        log("WARN: нет проектов со slug")
        return 1

    today_str = datetime.datetime.now().strftime("%d/%b/%Y")
    week_ago = datetime.datetime.now() - datetime.timedelta(days=7)

    today_visits = {}
    week_visits = {}
    total = 0
    skipped_local = 0
    skipped_status = 0
    skipped_unknown = 0

    with open(LOG, "r", errors="ignore") as f:
        for line in f:
            total += 1
            m = LINE_RE.match(line)
            if not m:
                continue
            host, ip, time_str, request, status, bytes_sent = m.groups()

            # Игнорируем локальные IP (тесты, docker, uptime-kuma)
            if ip in ("127.0.0.1", "::1") or ip.startswith("172.17."):
                skipped_local += 1
                continue

            # Только 2xx/3xx
            if not re.match(r"^[23][0-9][0-9]$", status):
                skipped_status += 1
                continue

            # Только известные поддомены
            if host not in slug_map:
                skipped_unknown += 1
                continue

            # Парсим дату (без таймзоны, локальное время)
            try:
                dt = datetime.datetime.strptime(time_str[:20], "%d/%b/%Y:%H:%M:%S")
            except ValueError:
                continue

            if today_str in time_str:
                today_visits.setdefault(host, set()).add(ip)
            if dt >= week_ago:
                week_visits.setdefault(host, set()).add(ip)

    log(f"Прочитано: {total} (local: {skipped_local}, не-2xx/3xx: {skipped_status}, unknown: {skipped_unknown})")

    redis_pass = get_redis_password()
    if not redis_pass:
        log("ERROR: REDIS_PASSWORD не найден")
        return 1

    ts = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    cmds = []
    for host, ip_set in today_visits.items():
        pid = slug_map.get(host)
        if not pid: continue
        today_cnt = len(ip_set)
        week_cnt = len(week_visits.get(host, set()))
        cmds.append(f"HSET visits:{pid} today {today_cnt} week {week_cnt} updated {ts}")
        cmds.append(f"EXPIRE visits:{pid} 604800")

    if not cmds:
        log("INFO: 0 уникальных внешних посещений сегодня")
        return 0

    try:
        subprocess.run(
            ["docker", "exec", "-i", REDIS, "redis-cli", "--no-auth-warning", "-a", redis_pass, "-n", "1"],
            input="\n".join(cmds), text=True, capture_output=True, timeout=15
        )
    except Exception as e:
        log(f"ERROR redis: {e}")
        return 1

    log(f"OK: обновлено {len(cmds)//2} проектов")
    for host in today_visits:
        log(f"  {host}: {len(today_visits[host])} сегодня / {len(week_visits.get(host, set()))} за неделю")
    return 0

if __name__ == "__main__":
    sys.exit(main())
