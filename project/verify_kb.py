# -*- coding: utf-8 -*-
"""Временная проверка KB-эндпоинтов на проде (Этап 3.1). Удаляется после проверки."""
import hashlib
import hmac
import json
import os
import sys
import urllib.parse
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://127.0.0.1:8502/api"

# urllib подхватывает HTTP_PROXY из окружения контейнера → обходим прокси напрямую.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _token_for(password: str, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), password.encode("utf-8"), hashlib.sha256).hexdigest()


def call(method: str, path: str, body: dict | None = None, timeout: int = 60):
    token = _token_for(os.environ.get("PANEL_PASSWORD", ""), os.environ.get("SECRET_KEY", ""))
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
        },
    )
    with _OPENER.open(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> int:
    checks = 0
    failed = 0

    def check(name: str, ok: bool, detail: str):
        nonlocal checks, failed
        checks += 1
        flag = "OK " if ok else "FAIL"
        if not ok:
            failed += 1
        print(f"[{flag}] {name}: {detail}")

    # 1. stats
    s = call("GET", "/ops/kb/stats")
    check("stats", s.get("ok") is True and s.get("n_docs", 0) > 0,
          f"docs={s.get('n_docs')} sources={s.get('n_sources')} terms={s.get('n_terms')}")

    # 2. search — smtp
    hits = call("GET", "/ops/kb/search?q=" + urllib.parse.quote("настройка smtp почты") + "&top_k=3").get("hits", [])
    check("search smtp", len(hits) > 0, f"hits={len(hits)} top={hits[0].get('title') if hits else '-'} src={hits[0].get('source') if hits else '-'}")

    # 3. search — deploy/витрина
    hits2 = call("GET", "/ops/kb/search?q=" + urllib.parse.quote("как задеплоить сайт витрину") + "&top_k=3").get("hits", [])
    check("search deploy", len(hits2) > 0, f"hits={len(hits2)} top={hits2[0].get('title') if hits2 else '-'} src={hits2[0].get('source') if hits2 else '-'}")

    # 4. empty query -> 400
    try:
        call("GET", "/ops/kb/search?q=&top_k=5")
        check("empty q -> 400", False, "expected 400 but got 200")
    except urllib.error.HTTPError as e:
        check("empty q -> 400", e.code == 400, f"http={e.code}")

    # 5. rebuild (POST)
    r = call("POST", "/ops/kb/rebuild", {})
    check("rebuild", r.get("ok") is True and r.get("n_docs", 0) > 0,
          f"docs={r.get('n_docs')} sources={r.get('n_sources')} dur={r.get('duration_s')}")

    # 6. ask (DeepSeek, синхронно, до 60с)
    try:
        a = call("GET", "/ops/kb/ask?q=" + urllib.parse.quote("какие проекты есть на сервере и как они развёрнуты") + "&top_k=5", timeout=90)
        ok = a.get("ok") is True and bool(a.get("answer", "").strip())
        check("ask DeepSeek", ok, f"model={a.get('model')} answer_len={len(a.get('answer') or '')} hits={len(a.get('hits') or [])}")
    except Exception as e:  # noqa: BLE001
        check("ask DeepSeek", False, f"exc={e}")

    print(f"\n{checks - failed}/{checks} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
