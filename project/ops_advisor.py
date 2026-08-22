#!/usr/bin/env python3
"""
ops_advisor.py — AI-агент-советник по инфраструктуре (READ-ONLY).

Что делает:
  1) Собирает «снапшот» системы БЕЗ изменений:
       - system_overview (LLM, сайты, DNS, мониторинг, возможности)
       - метрики (CPU/RAM/диск) через psutil (как vps_monitor.py)
       - последние инциденты из system_incidents.jsonl
       - хвост логов docker + docker ps
       - nginx -t (проверка конфига, read-only)
       - последние записи журнала советника (история, чтобы не повторяться)
  2) Вызывает LLM (DeepSeek) через тот же канал, что public_chat:
       - советник НЕ использует ReAct-цикл и инструменты — только анализ текста.
       - всегда DeepSeek (не Ollama): диагностика сервера требует облачного мозга.
  3) Получает структурированный ответ: диагноз + план с приоритетами P0/P1/P2
     и конкретными командами (без авто-выполнения опасных шагов).
  4) Пишет рекомендацию в журнал ops_advisor_recommendations.jsonl.
  5) По флагу --notify отправляет проблему через ЕДИНЫЙ оркестратор
     инцидентов (incident_orchestrator.py): дедуп, тихие интервалы, один VK-канал.
  6) Не меняет систему: НИКАКИХ docker restart / правок конфигов / деплоя.
     Это уровень L0–L1 из плана: AI предлагает, человек подтверждает.

Запуск:
  python ops_advisor.py                  # один анализ, без уведомления
  python ops_advisor.py --notify         # анализ + отправить итог в VK
  python ops_advisor.py --focus memory   # акцент на память/диск (без полного обзора)

Cron (раз в час), пример crontab:
  0 * * * * cd /opt/ai-helper/project && /usr/bin/python3 ops_advisor.py --notify >> /var/log/ops_advisor.log 2>&1

Переменные окружения (.env):
  DEEPSEEK_API_KEY, DEEPSEEK_MODEL       — как в остальных модулях
  VK_COMMUNITY_TOKEN, VK_ADMIN_USER_ID   — VK-уведомления (как Node vk.js)
  OPS_ADVISOR_NOTIFY=1                   — флаг «уведомлять» по умолчанию
  OPS_ADVISOR_SKIP_NGINX=1               — не дёргать nginx -t (если нет прав)
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

# project/ в PYTHONPATH
_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def _load_env(path: Path) -> None:
    """Минимальный загрузчик .env: KEY=VALUE в os.environ (без перезаписи).

    Нужен потому, что хостовый python3 не экспортирует .env в shell
    (в Docker это делает env_file). Не тянем python-dotenv — только stdlib.
    """
    if not path.is_file():
        return
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
                value = value[1:-1]
            if key and key not in os.environ:
                os.environ[key] = value
    except Exception:
        pass


_load_env(_ROOT / ".env")

DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
RECOMMENDATIONS_FILE = DATA_DIR / "ops_advisor_recommendations.jsonl"
INCIDENTS_FILE = DATA_DIR / "system_incidents.jsonl"
LOG_FILE = DATA_DIR / "ops_advisor.log"

# --- Прямой вызов DeepSeek (без тяжёлых зависимостей: только urllib) ----------
# URL/модель совпадают с agent.py (DEEPSEEK_API_URL / DEEPSEEK_DEFAULT_MODEL).
# Не импортируем agent/core, чтобы советник работал на голом python3
# (без pydantic/llama-index), которые ставятся только в Docker.
DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions"
DEEPSEEK_DEFAULT_MODEL = "deepseek-chat"


def _http_post_json(url: str, payload: Dict[str, Any], headers: Dict[str, str], timeout: float = 120.0) -> Dict[str, Any]:
    """POST JSON через urllib (без внешних зависимостей)."""
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return {"ok": True, "data": data}
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
        except Exception:
            detail = ""
        return {"ok": False, "error": f"HTTP {exc.code}: {detail}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:400]}


def _deepseek_think(system_prompt: str, user_text: str, *, max_tokens: int = 2200) -> Dict[str, Any]:
    """Однократный запрос к DeepSeek (без ReAct-цикла). Возвращает {ok, text}."""
    api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    model = os.environ.get("DEEPSEEK_MODEL", "").strip() or DEEPSEEK_DEFAULT_MODEL
    # Не полагаемся только на env: если ключ лежит в файле настроек core,
    # пробуем прочитать и оттуда (без импорта core — только чтение settings.json).
    if not api_key:
        try:
            settings_file = Path.home() / ".ai-helper" / "settings.json"
            if settings_file.is_file():
                data = json.loads(settings_file.read_text(encoding="utf-8"))
                api_key = str(data.get("deepseek_api_key") or "").strip() or api_key
                model = str(data.get("deepseek_model") or "").strip() or model
        except Exception:
            pass

    if not api_key:
        return {"ok": False, "error": "Нет DEEPSEEK_API_KEY — советник не может работать. Задай в .env."}

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_text[:12000]},
    ]
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": 0.2,
        "stream": False,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    res = _http_post_json(DEEPSEEK_API_URL, payload, headers)
    if not res.get("ok"):
        return {"ok": False, "error": res.get("error", "DeepSeek недоступен")}
    data = res.get("data") or {}
    try:
        text = (data.get("choices") or [{}])[0].get("message", {}).get("content") or ""
        text = text.strip()
    except Exception as exc:
        return {"ok": False, "error": f"неожиданный формат ответа DeepSeek: {exc}"}
    if not text:
        return {"ok": False, "error": "DeepSeek вернул пустой ответ"}
    return {"ok": True, "text": text, "model": model}


# --- Сбор фактов (read-only) ---------------------------------------------------
def _metrics() -> Dict[str, Any]:
    try:
        import psutil
        mem = psutil.virtual_memory()
        return {
            "cpu_percent": psutil.cpu_percent(interval=1),
            "ram_percent": mem.percent,
            "ram_used_gb": round(mem.used / 1024**3, 1),
            "ram_total_gb": round(mem.total / 1024**3, 1),
        }
    except Exception as exc:
        return {"error": f"psutil: {exc}"}


def _disk(path: str = "/") -> Dict[str, Any]:
    try:
        import shutil
        total, used, free = shutil.disk_usage(path)
        return {
            "total_gb": round(total / 1024**3, 1),
            "used_gb": round(used / 1024**3, 1),
            "free_gb": round(free / 1024**3, 1),
            "used_percent": round(used / total * 100, 1),
        }
    except Exception as exc:
        return {"error": str(exc)}


def _docker_ps() -> List[Dict[str, Any]]:
    """Статус docker-контейнеров. Docker может быть недоступен из Python-окружения."""
    try:
        out = subprocess.run(
            ["docker", "ps", "--format", "{{.Names}}\t{{.Status}}\t{{.Ports}}"],
            capture_output=True, text=True, timeout=15,
        )
        if out.returncode != 0:
            return [{"error": out.stderr.strip()[:300]}]
        rows = []
        for line in out.stdout.strip().splitlines():
            if not line.strip():
                continue
            parts = line.split("\t")
            rows.append({"name": parts[0], "status": parts[1], "ports": parts[2] if len(parts) > 2 else ""})
        return rows
    except Exception as exc:
        return [{"error": f"docker ps: {exc}"}]


def _nginx_test() -> Dict[str, Any]:
    if os.environ.get("OPS_ADVISOR_SKIP_NGINX", "").strip().lower() in {"1", "true", "yes"}:
        return {"skipped": True, "reason": "OPS_ADVISOR_SKIP_NGINX=1"}
    try:
        out = subprocess.run(
            ["nginx", "-t"], capture_output=True, text=True, timeout=10,
        )
        return {
            "ok": out.returncode == 0,
            "stdout": out.stdout.strip()[:1000],
            "stderr": out.stderr.strip()[:1000],
        }
    except FileNotFoundError:
        return {"skipped": True, "reason": "nginx не найден в PATH (это ок в контейнере)"}
    except Exception as exc:
        return {"error": str(exc)[:300]}


def _tail(path: Path, n: int = 40, max_line: int = 400) -> List[str]:
    """Хвост журнала/лога (последние n строк)."""
    if not path.is_file():
        return []
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        out = []
        for line in lines[-n:]:
            line = line.strip()
            if line:
                out.append(line[:max_line])
        return out
    except Exception:
        return []


def _recent_incidents(n: int = 10) -> List[Dict[str, Any]]:
    """Последние инциденты из system_incidents.jsonl (самые свежие)."""
    if not INCIDENTS_FILE.is_file():
        return []
    try:
        rows = []
        for line in INCIDENTS_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        return rows[-n:]
    except Exception:
        return []


def _recent_recommendations(n: int = 5) -> List[Dict[str, Any]]:
    """Свои прошлые рекомендации — чтобы советник видел «что уже предлагал»."""
    if not RECOMMENDATIONS_FILE.is_file():
        return []
    try:
        rows = []
        for line in RECOMMENDATIONS_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        return rows[-n:]
    except Exception:
        return []


def _system_overview_summary() -> str:
    try:
        import system_overview as so
        caps = so.CAPABILITIES
        lines = ["Возможности платформы:"]
        for c in caps:
            lines.append(f"- {c.get('id')}: {c.get('label')} — deepseek={c.get('deepseek')} panel={c.get('panel')}")
        return "\n".join(lines)
    except Exception as exc:
        return f"system_overview недоступен: {exc}"


def _collect_snapshot(*, focus: str = "") -> Dict[str, Any]:
    """Собирает read-only снапшот системы."""
    snap: Dict[str, Any] = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "metrics": _metrics(),
        "disk": _disk("/"),
        "docker_ps": _docker_ps(),
        "nginx_test": _nginx_test(),
        "recent_incidents": _recent_incidents(10),
        "overview": _system_overview_summary(),
        "recent_recommendations": _recent_recommendations(5),
    }
    if focus == "memory":
        # Акцент на память/диск — не тянем полный обзор и лог docker.
        snap["overview"] = "(пропущен, focus=memory)"
    else:
        # Хвост логов docker (последние строки из контейнеров) — только если docker доступен.
        log_tail: List[str] = []
        for c in snap["docker_ps"]:
            name = c.get("name")
            if not name or "error" in c:
                continue
            try:
                out = subprocess.run(
                    ["docker", "logs", "--tail", "20", name],
                    capture_output=True, text=True, timeout=10,
                )
                if out.stdout.strip():
                    log_tail.append(f"--- {name} ---")
                    log_tail.extend(out.stdout.strip().splitlines()[-15:])
                if out.stderr.strip():
                    log_tail.append(f"--- {name} (stderr) ---")
                    log_tail.extend(out.stderr.strip().splitlines()[-10:])
            except Exception:
                continue
        snap["docker_logs_tail"] = log_tail[:80]
    return snap


# --- Промпт --------------------------------------------------------------------
SYSTEM_PROMPT = """Ты — AI-агент-советник по инфраструктуре сервера AI Helper (read-only).
Твоя задача: по снапшоту системы дать КРАТКИЙ диагноз и приоритетный план действий.
Ты НЕ выполняешь никаких изменений — только предлагаешь, человек подтверждает.

Инфраструктура (что обслуживается):
- панель neobrain.site (/console, Next.js, контейнер web:3000)
- API AI Helper (контейнер app:8502, python api.py)
- публичная витрина AI Helper (/sites/ai)
- 5mb2.ru (SEO-сайт / игры, контейнер neobrain-web:8080, PHP)
- ollama, redis, postgres (ai-helper-db), mysql
- nginx (на хосте), docker compose, cloudflare AI gateway

Формат ответа (строго):
1) РЕЗЮМЕ — 2-3 строки: что в порядке, что под угрозой.
2) ПРОБЛЕМЫ — список с приоритетом:
   [P0] критично сейчас (сервис лежит/данные под угрозой)
   [P1] важно скоро (деградация, рост риска)
   [P2] улучшение (проактив)
   Для каждой: симптом → вероятная причина → КОНКРЕТНАЯ read-only команда для проверки
   (например: docker logs <c> --tail 100, df -h, nginx -t, docker stats) →
   предложение фикса с пометкой «нужно подтверждение человека».
3) ИТОГ — одна строка: что сделать первым делом.

Правила:
- Не выдумывай факты: опирайся ТОЛЬКО на снапшот.
- Не предлагай удалять данные, менять пароли/ключи, платить — это вне твоей зоны.
- Если всё ок — так и скажи кратко (P2-идеи допустимы, но без «воды»).
- Пиши по-русски, компактно, без markdown-разметки (только текст и переносы строк).
- Команды для проверки — только READ-ONLY (docker logs, df, free, nginx -t, docker stats)."""


# --- Отправка через единый оркестратор (пирамида E1) ---------------------------
ORCHESTRATOR = Path(__file__).resolve().parent / "incident_orchestrator.py"


def _notify_via_orchestrator(message: str, focus: str = "") -> Dict[str, Any]:
    """Зарегистрировать проблему в оркестраторе инцидентов (дедуп + VK).

    Оркестратор сам решает по анти-спаму (тихие интервалы) и шлёт в VK
    через единый канал sendAdminAlert (neobrain-web). Здесь — только вызов.
    Severity: [P0] → down (🟥), [P1] → degradation (🟧).
    ORCH_DRY=1 — режим dry-run (без реальной отправки).
    """
    severity = "down" if "[P0]" in message else "degradation"
    cmd = [
        sys.executable, str(ORCHESTRATOR), "report",
        "--component", "ops",
        "--severity", severity,
        "--title", "🤖 Инфра-советник: найдена проблема",
        "--detail", summarize_for_vk(message),
        "--fingerprint", f"advisor:{focus or 'full'}",
        "--who", "ops_advisor",
    ]
    if os.environ.get("ORCH_DRY", "0").strip().lower() in {"1", "true", "yes"}:
        cmd.append("--dry")
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        # Оркестратор при --dry печатает dry-run-сообщение ПЕРЕД JSON — ищем последний {...}.
        out = (p.stdout or "") + "\n" + (p.stderr or "")
        # Первая '{' — начало JSON (dry-run текст не содержит '{'), последняя '}' — его конец.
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
        print(f"[ops_advisor] оркестратор недоступен: {exc}")
        return {"ok": False, "error": str(exc)[:300]}


# --- Логирование ---------------------------------------------------------------
def _log(msg: str) -> None:
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now(timezone.utc).isoformat()} {msg}\n")
    except Exception:
        pass


def _save_recommendation(rec: Dict[str, Any]) -> None:
    try:
        RECOMMENDATIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(RECOMMENDATIONS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"[ops_advisor] не удалось сохранить рекомендацию: {exc}")


# --- Главная логика ------------------------------------------------------------
def build_advice_text(snapshot: Dict[str, Any]) -> str:
    """Компактное текстовое представление снапшота для LLM."""
    parts: List[str] = []
    parts.append(f"Время снапшота: {snapshot.get('ts')}")
    parts.append(f"Метрики: {json.dumps(snapshot.get('metrics'), ensure_ascii=False)}")
    parts.append(f"Диск /: {json.dumps(snapshot.get('disk'), ensure_ascii=False)}")
    parts.append(f"Docker контейнеры: {json.dumps(snapshot.get('docker_ps'), ensure_ascii=False)}")
    parts.append(f"nginx -t: {json.dumps(snapshot.get('nginx_test'), ensure_ascii=False)}")
    parts.append("--- Возможности платформы ---")
    parts.append(str(snapshot.get("overview") or ""))
    if snapshot.get("docker_logs_tail"):
        parts.append("--- Хвост логов docker ---")
        parts.append("\n".join(snapshot["docker_logs_tail"]))
    parts.append("--- Последние инциденты ---")
    parts.append(json.dumps(snapshot.get("recent_incidents") or [], ensure_ascii=False)[:4000])
    parts.append("--- Мои прошлые рекомендации (не повторяй) ---")
    parts.append(json.dumps(snapshot.get("recent_recommendations") or [], ensure_ascii=False)[:3000])
    return "\n".join(parts)


def summarize_for_vk(text: str) -> str:
    """Краткий итог для VK (первые ~4000 символов, без лишнего)."""
    t = text.strip()
    if len(t) <= 4000:
        return t
    return t[:4000] + "\n… (обрезано, полный отчёт в журнале)"


def _has_problem_markers(text: str) -> bool:
    """Есть ли в совете [P0]/[P1] — критические/важные проблемы (для условного уведомления)."""
    return "[P0]" in text or "[P1]" in text


def run_advisor(*, focus: str = "", notify: bool = False) -> Dict[str, Any]:
    """Один проход советника. Возвращает полный результат."""
    started = time.time()
    notify = notify or os.environ.get("OPS_ADVISOR_NOTIFY", "0").strip().lower() in {"1", "true", "yes"}
    notify_on_problems = os.environ.get("OPS_ADVISOR_NOTIFY_ON_PROBLEMS", "0").strip().lower() in {"1", "true", "yes"}
    _log(f"start focus={focus!r} notify={notify} notify_on_problems={notify_on_problems}")

    snapshot = _collect_snapshot(focus=focus)
    advice = _deepseek_think(SYSTEM_PROMPT, build_advice_text(snapshot))

    result: Dict[str, Any] = {
        "ts": snapshot.get("ts"),
        "focus": focus,
        "snapshot": {k: v for k, v in snapshot.items() if k != "overview"},
        "llm": {"ok": advice.get("ok"), "model": advice.get("model"), "error": advice.get("error")},
        "advice": advice.get("text", "") if advice.get("ok") else "",
        "notify": None,
        "duration_s": round(time.time() - started, 1),
    }

    # Сохраняем рекомендацию (только если LLM ответил успешно).
    if advice.get("ok"):
        _save_recommendation({
            "ts": result["ts"],
            "focus": focus,
            "advice": result["advice"],
            "model": advice.get("model"),
        })

    # Уведомление в VK — только когда есть содержательный ответ.
    if notify and advice.get("ok"):
        if notify_on_problems and not _has_problem_markers(result["advice"]):
            result["notify"] = {"ok": False, "skipped": True, "reason": "нет [P0]/[P1] — уведомление пропущено"}
        else:
            result["notify"] = _notify_via_orchestrator(result["advice"], focus=focus)
    elif notify:
        result["notify"] = {"ok": False, "skipped": True, "reason": "LLM не ответил — не шлём пустое"}

    _log(f"done ok={advice.get('ok')} duration={result['duration_s']}s notify={result['notify']}")
    return result


# --- CLI -----------------------------------------------------------------------
def main() -> int:
    import argparse
    p = argparse.ArgumentParser(description="AI-агент-советник по инфраструктуре (read-only)")
    p.add_argument("--notify", action="store_true", help="уведомить через оркестратор (VK) при проблеме")
    p.add_argument("--focus", default="", choices=["", "memory"], help="акцент анализа")
    args = p.parse_args()

    result = run_advisor(focus=args.focus, notify=args.notify)

    print("=" * 60)
    print(json.dumps(result.get("snapshot", {}), ensure_ascii=False, indent=2))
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
