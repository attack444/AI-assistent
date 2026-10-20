#!/usr/bin/env python3
"""Metrics collector for dynamic app-* containers (Phase 6.4).

Runs every 2 minutes via cron. For each container with label neobrain.app=1:
  - docker stats --no-stream --format json -> cpu%, memUsage, mem%
  - redis-cli -n 1 HSET metrics:app-<id> cpu memUsed memLimit memPct ts
  - EXPIRE 300

Read by GET /api/projects/:id/metrics (web/src/controllers/projectController.js).
"""
import subprocess
import json
import sys
import datetime

LOG = "/var/log/ai-helper/metrics.log"
REDIS_CONTAINER = "ai-helper-redis"


def log(msg):
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = "[%s] %s" % (ts, msg)
    print(line, flush=True)
    try:
        with open(LOG, "a") as f:
            f.write(line + "\n")
    except Exception:
        pass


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


def to_mb(s):
    s = s.strip()
    if not s:
        return 0
    if s.endswith("GiB"):
        return int(float(s[:-3]) * 1024)
    if s.endswith("MiB"):
        return int(float(s[:-3]))
    if s.endswith("KiB"):
        return int(float(s[:-3]) / 1024)
    if s.endswith("B"):
        return int(float(s[:-1]) / (1024 * 1024))
    try:
        return int(float(s))
    except Exception:
        return 0


def main():
    try:
        ps = subprocess.check_output(
            ["docker", "ps", "--filter", "label=neobrain.app=1", "--format", "{{.Names}}"],
            text=True, timeout=10,
        ).strip()
    except subprocess.CalledProcessError as e:
        log("docker ps failed: %s" % e)
        return 1

    names = [n for n in ps.split("\n") if n and n.startswith("app-")]
    if not names:
        log("no app-* containers")
        return 0

    try:
        stats_out = subprocess.check_output(
            ["docker", "stats", "--no-stream", "--format", "{{json .}}"] + names,
            text=True, timeout=30,
        ).strip()
    except subprocess.CalledProcessError as e:
        log("docker stats failed: %s" % e)
        return 1

    password = get_redis_password()
    if not password:
        log("REDIS_PASSWORD not found in .env, skipping")
        return 1

    ts = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")
    count = 0
    for line in stats_out.split("\n"):
        if not line.strip():
            continue
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        name = d.get("Name", "")
        if not name.startswith("app-"):
            continue
        project_id = name[4:]

        cpu = (d.get("CPUPerc", "0%") or "0%").rstrip("%").strip() or "0"
        mem_pct = (d.get("MemPerc", "0%") or "0%").rstrip("%").strip() or "0"
        mem_usage = d.get("MemUsage", "") or ""
        parts = mem_usage.split(" / ")
        if len(parts) != 2:
            log("%s: bad MemUsage '%s', skipping" % (name, mem_usage))
            continue
        mem_used_mb = to_mb(parts[0])
        mem_limit_mb = to_mb(parts[1])

        key = "metrics:app-%s" % project_id
        cmds = (
            "HSET %s cpu %s memUsed %d memLimit %d memPct %s ts %s\n"
            "EXPIRE %s 300\n"
        ) % (key, cpu, mem_used_mb, mem_limit_mb, mem_pct, ts, key)

        try:
            subprocess.run(
                ["docker", "exec", "-i", REDIS_CONTAINER, "redis-cli",
                 "--no-auth-warning", "-a", password, "-n", "1"],
                input=cmds, text=True, capture_output=True, timeout=10,
            )
            count += 1
        except Exception as e:
            log("%s: redis write failed: %s" % (name, e))

    log("updated %d metrics" % count)
    return 0


if __name__ == "__main__":
    sys.exit(main())
