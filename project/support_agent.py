#!/usr/bin/env python3
"""
support_agent.py — AI-агент сопровождения клиентов (Этап 2.4).

Что делает (read-only + черновики, ничего клиенту НЕ отправляется):
  1) Читает НОВЫЕ лиды из ~/.ai-helper/widget_leads.jsonl (их собирает
     виджет public_chat — Этап 2.3). «Новые» = ещё не обработанные (нет
     в support_tickets.jsonl по ключу lead_id).
  2) Для каждого лида вызывает DeepSeek: классифицирует тип обращения,
     релевантную услугу, срочность и НУЖНО ЛИ эскалировать человеку
     (перезвонить, негатив, платежи, пароли/доступы, сложная задача).
  3) Генерирует ЧЕРНОВИК ответа клиенту (L1 — человек проверяет и
     отправляет сам; агент НЕ пишет клиенту).
  4) Записывает тикет в ~/.ai-helper/support_tickets.jsonl (status=draft).
  5) По флагу --notify шлёт владельцу в VK краткое резюме: кто оставил
     заявку, контакт, услуга, надо ли эскалировать.
     Уведомление идёт через ЕДИНЫЙ оркестратор инцидентов (пирамида E1).

Уровень автономии: L0 (чтение журналов) + L1 (генерация черновика).
Никаких исходящих писем/звонков/правок — только журнал и уведомление.

Запуск:
  python support_agent.py                    # обработать новые лиды (без VK)
  python support_agent.py --notify           # + VK-уведомление владельцу
  python support_agent.py --since 2026-08-19 # перечитать и все лиды с даты
  python support_agent.py --replay           # пересоздать тикеты по ВСЕМ лидам

Переменные окружения (.env):
  DEEPSEEK_API_KEY, DEEPSEEK_MODEL        — как в остальных модулях
  VK_COMMUNITY_TOKEN, VK_ADMIN_USER_ID    — VK-уведомления (как vk.js)
  SUPPORT_AGENT_NOTIFY=1                  — флаг «уведомлять» по умолчанию
  SUPPORT_AUTO_ESCALATE=1                 — всегда эскалировать лиды с контактом
"""
from __future__ import annotations

import json
import os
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

# Переиспользуем утилиты ops_advisor (чистый stdlib, без тяжёлых зависимостей).
# _notify_via_orchestrator — отправка через единый оркестратор (пирамида E1).
from ops_advisor import _deepseek_think, _load_env, _notify_via_orchestrator  # noqa: E402

_load_env(_ROOT / ".env")

DATA_DIR = Path(os.environ.get("AI_HELPER_DATA", str(Path.home() / ".ai-helper")))
LEADS_FILE = DATA_DIR / "widget_leads.jsonl"
TICKETS_FILE = DATA_DIR / "support_tickets.jsonl"
LOG_FILE = DATA_DIR / "support_agent.log"


# --- Промпт --------------------------------------------------------------------
SYSTEM_PROMPT = """Ты — AI-агент сопровождения клиентов студии 5MB2 Digital и платформы AI Helper.
Ты обрабатываешь заявки, оставленные через чат-виджеты на сайтах. Твоя задача — по тексту
заявки классифицировать обращение и подготовить ЧЕРНОВИК ответа клиенту (его проверит и
отправит человек). Ты НЕ отправляешь ничего клиенту — только готовишь текст и рекомендацию.

Услуги студии 5MB2 Digital (SEO для бизнеса в России):
1) SEO-аудит — от 29 000 ₽, срок 5–10 раб. дней.
2) SEO-продвижение — от 55 000 ₽/мес, от 3 месяцев.
3) Local SEO — от 40 000 ₽/мес. Карты, региональные посадочные, отзывы, NAP.
4) Техническое SEO — от 35 000 ₽. CWV, индексация, Schema, миграции.
5) Контент для SEO — от 4 500 ₽/стр. ТЗ, услуги, статьи.
Платформа AI Helper: чат на витрине, публичный деплой статики, виджет чата, кабинет (Free/Starter/Pro).

Формат ответа (строго JSON, без markdown-обёртки):
{
  "type": "sale" | "support" | "question" | "other",
  "service": "seo-audit" | "seo-promotion" | "local-seo" | "tech-seo" | "content" | "ai-helper" | "other",
  "escalate": true|false,
  "escalate_reason": "короткая причина (только если escalate)",
  "urgency": "low" | "medium" | "high",
  "summary": "одна строка: суть обращения",
  "draft_reply": "готовый черновик ответа клиенту по-русски, 2-4 предложения, вежливо, без «воды», с одним CTA"
}

Правила эскалации (escalate=true):
- клиент просит перезвонить/написать в мессенджер/указал срочный дедлайн → escalate
- негатив, жалоба, недовольство ценой/сроками → escalate
- вопрос про оплату, договор, доступы, пароли, правки боевого сайта → escalate
- задача сложная или неоднозначная (интеграция, кастомная разработка) → escalate
В остальных случаях escalate=false.

Draft-reply:
- для type=sale: подтверди заявку, кратко обозначь услугу/шаг, попроси удобный способ связи
  (телефон/почту), без давления; CTA «оставить заявку» не нужен — она уже есть.
- для type=support: признай вопрос, дай практический ответ или скажи, что передаёте специалисту.
- для type=question: ответь по сути, если знаешь; иначе предложи заявку.
- Не выдумывай факты и цены, которых нет выше.
- Пиши по-русски."""


# --- Логирование ---------------------------------------------------------------
def _log(msg: str) -> None:
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now(timezone.utc).isoformat()} {msg}\n")
    except Exception:
        pass


# --- Работа с журналами ---------------------------------------------------------
def _read_jsonl(path: Path, limit: int = 0) -> List[Dict[str, Any]]:
    if not path.is_file():
        return []
    out: List[Dict[str, Any]] = []
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except Exception:
                continue
    except Exception:
        return []
    return out[-limit:] if limit else out


def _lead_key(lead: Dict[str, Any]) -> str:
    """Стабильный ключ лида (для дедупликации)."""
    # Приоритет: ts + message. Если ts нет — message целиком.
    ts = str(lead.get("ts") or "")
    msg = str(lead.get("message") or "")
    if ts:
        return f"{ts}|{msg[:80]}"
    return f"msg|{msg[:80]}"


def _existing_ticket_keys(limit: int = 2000) -> set:
    keys = set()
    for t in _read_jsonl(TICKETS_FILE, limit=limit):
        k = t.get("lead_id")
        if k:
            keys.add(k)
    return keys


def _save_ticket(ticket: Dict[str, Any]) -> None:
    try:
        TICKETS_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(TICKETS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(ticket, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"[support_agent] не удалось сохранить тикет: {exc}")


def _build_context(lead: Dict[str, Any]) -> str:
    parts: List[str] = []
    parts.append(f"Сайт/подсказка: {lead.get('site') or ''}")
    parts.append(f"Телефон: {lead.get('phone') or ''}")
    parts.append(f"Email: {lead.get('email') or ''}")
    parts.append(f"Сообщение: {lead.get('message') or ''}")
    return "\n".join(parts)


def _parse_json_block(text: str) -> Dict[str, Any]:
    """Достаём JSON из ответа LLM (устойчиво к markdown-обёртке)."""
    t = text.strip()
    if t.startswith("```"):
        # снимаем ```json ... ```
        lines = t.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        t = "\n".join(lines).strip()
    try:
        data = json.loads(t)
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    # Ищем первый {...} в тексте
    start, end = t.find("{"), t.rfind("}")
    if start != -1 and end > start:
        try:
            data = json.loads(t[start:end + 1])
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def process_lead(lead: Dict[str, Any]) -> Dict[str, Any]:
    """Один лид → тикет (классификация + черновик ответа). Возвращает тикет."""
    started = time.time()
    lead_key = _lead_key(lead)
    llm = _deepseek_think(SYSTEM_PROMPT, _build_context(lead), max_tokens=900)
    parsed: Dict[str, Any] = {}
    if llm.get("ok"):
        parsed = _parse_json_block(llm.get("text", ""))

    # Дефолты, если LLM не ответил / не смог распарсить.
    parsed.setdefault("type", "other")
    parsed.setdefault("service", "other")
    parsed.setdefault("escalate", False)
    parsed.setdefault("escalate_reason", "")
    parsed.setdefault("urgency", "medium")
    parsed.setdefault("summary", (lead.get("message") or "")[:120])
    parsed.setdefault("draft_reply", "")

    # Гарантированная эскалация, если в заявке контакт (телефон/почта)
    # и включён SUPPORT_AUTO_ESCALATE — лиды с контактом всегда вручную.
    auto_escalate = os.environ.get("SUPPORT_AUTO_ESCALATE", "1").strip().lower() in {"1", "true", "yes"}
    has_contact = bool(lead.get("phone") or lead.get("email"))
    if auto_escalate and has_contact:
        parsed["escalate"] = True
        if not parsed.get("escalate_reason"):
            parsed["escalate_reason"] = "есть контакт клиента — нужен ручной контакт"

    ticket: Dict[str, Any] = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "lead_id": lead_key,
        "lead": {
            "ts": lead.get("ts"),
            "site": lead.get("site"),
            "message": (lead.get("message") or "")[:500],
            "phone": lead.get("phone"),
            "email": lead.get("email"),
        },
        "type": parsed["type"],
        "service": parsed["service"],
        "escalate": bool(parsed["escalate"]),
        "escalate_reason": str(parsed.get("escalate_reason") or "")[:300],
        "urgency": str(parsed.get("urgency") or "medium"),
        "summary": str(parsed.get("summary") or "")[:300],
        "draft_reply": str(parsed.get("draft_reply") or "")[:2000],
        "status": "draft",
        "model": llm.get("model"),
        "llm_ok": bool(llm.get("ok")),
        "llm_error": llm.get("error"),
        "duration_s": round(time.time() - started, 1),
    }
    return ticket


def summarize_for_vk(tickets: List[Dict[str, Any]]) -> str:
    """Краткое резюме для VK: кто, контакт, услуга, эскалация."""
    lines: List[str] = ["🤝 Агент сопровождения — новые заявки"]
    for t in tickets:
        lead = t.get("lead") or {}
        contact = lead.get("phone") or lead.get("email") or "—"
        esc = "⚠️ эскалация" if t.get("escalate") else "обычная"
        lines.append(
            f"• {t.get('type')}/{t.get('service')} ({esc}) "
            f"[{t.get('urgency')}]\n  контакт: {contact}\n  суть: {t.get('summary')}"
        )
    lines.append("Черновики ответов — в журнале support_tickets.jsonl. Ответ клиенту — за человеком.")
    return "\n\n".join(lines)[:4000]


def run_support(*, notify: bool = False, since: str = "", replay: bool = False) -> Dict[str, Any]:
    """Один проход агента: новые лиды → тикеты (→ VK)."""
    started = time.time()
    notify = notify or os.environ.get("SUPPORT_AGENT_NOTIFY", "0").strip().lower() in {"1", "true", "yes"}
    _log(f"start notify={notify} since={since!r} replay={replay}")

    leads = _read_jsonl(LEADS_FILE)
    if since:
        leads = [l for l in leads if str(l.get("ts") or "").startswith(since)]
    _log(f"leads: total={len(leads)}")

    existing = set() if replay else _existing_ticket_keys()
    new_tickets: List[Dict[str, Any]] = []
    skipped = 0
    for lead in leads:
        key = _lead_key(lead)
        if not replay and key in existing:
            skipped += 1
            continue
        ticket = process_lead(lead)
        _save_ticket(ticket)
        new_tickets.append(ticket)
        _log(f"ticket: {key} type={ticket['type']} service={ticket['service']} "
             f"escalate={ticket['escalate']} llm_ok={ticket['llm_ok']}")

    result: Dict[str, Any] = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "leads_total": len(leads),
        "skipped_already_processed": skipped,
        "new_tickets": len(new_tickets),
        "escalated": sum(1 for t in new_tickets if t.get("escalate")),
        "llm_ok": sum(1 for t in new_tickets if t.get("llm_ok")),
        "tickets": new_tickets,
        "notify": None,
        "duration_s": round(time.time() - started, 1),
    }

    if notify and new_tickets:
        result["notify"] = _notify_via_orchestrator(
            summarize_for_vk(new_tickets), focus="support"
        )
    elif notify:
        result["notify"] = {"ok": False, "skipped": True, "reason": "нет новых заявок"}

    _log(f"done new={len(new_tickets)} skipped={skipped} notify={result['notify']}")
    return result


# --- CLI -----------------------------------------------------------------------
def main() -> int:
    import argparse
    p = argparse.ArgumentParser(description="AI-агент сопровождения клиентов (черновики, read-only)")
    p.add_argument("--notify", action="store_true", help="отправить резюме новых заявок в VK")
    p.add_argument("--since", default="", help="обработать лиды с даты (YYYY-MM-DD)")
    p.add_argument("--replay", action="store_true", help="пересоздать тикеты по ВСЕМ лидам")
    args = p.parse_args()

    result = run_support(notify=args.notify, since=args.since, replay=args.replay)

    print("=" * 60)
    print(json.dumps({
        "leads_total": result["leads_total"],
        "skipped": result["skipped_already_processed"],
        "new_tickets": result["new_tickets"],
        "escalated": result["escalated"],
        "llm_ok": result["llm_ok"],
        "duration_s": result["duration_s"],
        "notify": result["notify"],
    }, ensure_ascii=False, indent=2))
    print("=" * 60)
    for t in result["tickets"]:
        print(f"\n[{t['type']}/{t['service']}] esc={t['escalate']} urg={t['urgency']}")
        print(f"  контакт: {t['lead']['phone'] or t['lead']['email'] or '-'}")
        print(f"  суть: {t['summary']}")
        print(f"  черновик: {t['draft_reply']}")
    print("=" * 60)
    return 0


if __name__ == "__main__":
    sys.exit(main())
