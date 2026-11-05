#!/usr/bin/env bash
# NeoBrain: закрыть публичный Docker ingress 8080 снаружи.
# Nginx на хосте по-прежнему ходит на 127.0.0.1:8080.
set -euo pipefail
iface="${WAN_IF:-$(ip -4 route show default 2>/dev/null | awk '{print $5; exit}')}"
[ -n "$iface" ] || exit 0
command -v iptables >/dev/null 2>&1 || exit 0
iptables -C DOCKER-USER -i "$iface" -p tcp --dport 8080 -m comment --comment block-public-web-8080 -j DROP 2>/dev/null \
  || iptables -I DOCKER-USER 1 -i "$iface" -p tcp --dport 8080 -m comment --comment block-public-web-8080 -j DROP
