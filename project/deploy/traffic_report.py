#!/usr/bin/env python3
# =============================================================================
#  traffic_report.py — месячный учёт трафика по сайтам.
#
#  Nginx уже пишет clients.log в формате:
#    host ip [date] "request" status bytes
#  Скрипт раз в 15 минут пересчитывает СЕГОДНЯШНИЙ трафик по хостам и
#  дописывает посуточные JSON в .traffic/daily/<YYYY-MM-DD>.json.
#  Вчерашний день добирается из clients.log.1 (ротация в полночь).
#
#  Запуск: python3 traffic_report.py
# =============================================================================
import gzip
import json
import os
import re
import sys
from collections import defaultdict
from datetime import datetime, timedelta

LOG_DIR = os.environ.get("NGINX_LOG_DIR", "/var/log/nginx")
OUT_DIR = os.environ.get("TRAFFIC_DIR", "/opt/neobrain/deployed-sites/.traffic/daily")
MONTHS = {m: i for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}

LINE_RE = re.compile(
    r'^(?P<host>\S+)\s+\S+\s+\[(?P<day>\d{2})/(?P<mon>[A-Za-z]{3})/(?P<year>\d{4}):[^\]]*\]\s+"[^"]*"\s+\d+\s+(?P<bytes>\d+)\s*$'
)


def parse_file(path, agg):
    opener = gzip.open if path.endswith(".gz") else open
    try:
        with opener(path, "rt", errors="ignore") as f:
            for line in f:
                m = LINE_RE.match(line)
                if not m:
                    continue
                mon = MONTHS.get(m.group("mon"))
                if not mon:
                    continue
                date = f'{m.group("year")}-{mon:02d}-{int(m.group("day")):02d}'
                agg[date][m.group("host").lower()] += int(m.group("bytes"))
    except FileNotFoundError:
        pass


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    agg = defaultdict(lambda: defaultdict(int))
    # Сегодня + вчера (после ротации .1 — это вчера).
    parse_file(os.path.join(LOG_DIR, "clients.log"), agg)
    parse_file(os.path.join(LOG_DIR, "clients.log.1"), agg)
    # Ротация могла сжать вчерашний лог — читаем и .gz, если .1 нет.
    if not os.path.exists(os.path.join(LOG_DIR, "clients.log.1")):
        parse_file(os.path.join(LOG_DIR, "clients.log.1.gz"), agg)

    today = datetime.now().strftime("%Y-%m-%d")
    for date, hosts in agg.items():
        # Не перезаписываем уже закрытые дни (старше сегодня).
        if date < today and os.path.exists(os.path.join(OUT_DIR, date + ".json")):
            continue
        with open(os.path.join(OUT_DIR, date + ".json"), "w", encoding="utf-8") as f:
            json.dump({"date": date, "hosts": dict(hosts)}, f, ensure_ascii=False)

    # Чистим старше 60 дней.
    cutoff = (datetime.now() - timedelta(days=60)).strftime("%Y-%m-%d")
    for name in os.listdir(OUT_DIR):
        if name.endswith(".json") and name[:10] < cutoff:
            try:
                os.unlink(os.path.join(OUT_DIR, name))
            except OSError:
                pass

    print(f"[traffic] days={len(agg)} today={today}")


if __name__ == "__main__":
    sys.exit(main())
