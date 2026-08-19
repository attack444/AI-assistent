#!/usr/bin/env python3
"""
knowledge_base.py — База знаний платформы AI Helper (RAG, чистый stdlib).

Что делает:
  1) Собирает документы из трёх источников:
       - документация: project/deploy/*.md, README.md, AGENTS.md
       - история агентов: журналы JSONL в ~/.ai-helper
         (ops_advisor_recommendations, seo_recommendations, content_drafts,
          support_tickets, widget_leads, public_feedback, system_incidents)
       - витрина AI Helper: project/sites/ai/* (html/js)
  2) Нарезает документы на чанки (по заголовкам и размеру).
  3) Строит TF-IDF индекс (inverted index, pure stdlib) и сохраняет
     в DATA_DIR/knowledge_base.json.
  4) Поиск: TF-IDF косинусное сходство (без LLM, мгновенно).
  5) ask: поиск + ответ DeepSeek с цитатами источников (grounded RAG).
  6) Ничего не меняет в системе — только читает файлы и пишет свой индекс.

Запуск:
  python knowledge_base.py rebuild              # собрать и проиндексировать
  python knowledge_base.py search "как включить https" --top-k 5
  python knowledge_base.py ask "как задеплоить сайт?"
  python knowledge_base.py stats

REST (в api.py):
  GET  /ops/kb/search?q=...&top_k=5   — быстрый TF-IDF поиск
  GET  /ops/kb/ask?q=...&top_k=5      — ответ DeepSeek по контексту
  GET  /ops/kb/stats                  — статистика базы
  POST /ops/kb/rebuild                — пересобрать индекс

Переменные окружения (.env):
  AI_HELPER_DATA      — каталог данных (по умолчанию ~/.ai-helper)
  DEEPSEEK_API_KEY    — нужен только для `ask`
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

# project/ в PYTHONPATH
_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def _load_env(path: Path) -> None:
    """Минимальный загрузчик .env: KEY=VALUE в os.environ (без перезаписи)."""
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
INDEX_FILE = DATA_DIR / "knowledge_base.json"
LOG_FILE = DATA_DIR / "knowledge_base.log"

# --- Логирование ---------------------------------------------------------------
def _log(msg: str) -> None:
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now(timezone.utc).isoformat()} {msg}\n")
    except Exception:
        pass


# --- Текст: очистка и чанкование ----------------------------------------------
_TAG_RE = re.compile(r"<[^>]+>")
_SCRIPT_RE = re.compile(r"(?is)<(script|style)[^>]*>.*?</\1>")
_WORD_RE = re.compile(r"[a-zа-яё0-9][a-zа-яё0-9_]{1,}", re.IGNORECASE)

# Лёгкий набор стоп-слов (рус + англ); короткие токены (<3) отбрасываются в tokenize.
STOP_WORDS = set("""
без более бы был была были было быть вам вас весь во вот все всего всех вы где
да даже для до его ее если есть еще же за здесь и из или им их как ко когда кто
либо мне может можно мы на над надо не него нее нет ни них но ну об однако он она
они оно от очень по под при с со так также такой там те тем то того тоже той только
том ты у уже хоть хотя чего чем что чтобы эта эти это эту я между перед через после
кроме про ли то
the a an and or but if of to in on for with at by from as is are was were be been
being it its this that these those i you he she we they not no so do does did will
would can could should have has had
""".split())


def _collapse(text: str) -> str:
    """Схлопывает пустые строки и лишние пробелы."""
    if not text:
        return ""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    out = []
    prev_blank = False
    for ln in lines:
        if ln.startswith("#"):
            out.append(ln)
            prev_blank = False
        else:
            out.append(ln)
    return "\n".join(out)


def _read_text(path: Path, max_len: int = 60_000) -> str:
    """Читает текстовый файл (utf-8, errors=replace), схлопывает пустые строки."""
    if not path.is_file():
        return ""
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return ""
    return _collapse(text)[:max_len]


def _html_to_text(html: str) -> str:
    """Грубое превращение HTML в текст: убирает script/style/теги, декодирует entities."""
    text = _SCRIPT_RE.sub(" ", html or "")
    text = _TAG_RE.sub(" ", text)
    amp = "\u0026"
    entities = {
        amp + "nbsp;": " ",
        amp + "amp;": amp,
        amp + "lt;": "<",
        amp + "gt;": ">",
        amp + "quot;": '"',
        amp + "#39;": "'",
        amp + "laquo;": "\u00ab",
        amp + "raquo;": "\u00bb",
        amp + "mdash;": "\u2014",
        amp + "ndash;": "\u2013",
    }
    for ent, ch in entities.items():
        text = text.replace(ent, ch)
    return _collapse(text)


def chunk_text(text: str, max_len: int = 1800) -> List[str]:
    """Нарезает текст на чанки: новый чанк начинается с заголовка (#) или при
    превышении max_len. Возвращает непустые строки."""
    if not text:
        return []
    chunks: List[str] = []
    cur: List[str] = []
    cur_len = 0
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        is_heading = line.startswith("#")
        if is_heading and cur:
            chunks.append("\n".join(cur))
            cur, cur_len = [], 0
        cur.append(line)
        cur_len += len(line)
        if cur_len >= max_len:
            chunks.append("\n".join(cur))
            cur, cur_len = [], 0
    if cur:
        chunks.append("\n".join(cur))
    return [c.strip() for c in chunks if c.strip()]


def tokenize(text: str) -> List[str]:
    """Токенизация для TF-IDF: нижний регистр, слова/цифры, минус стоп-слова и короткие."""
    if not text:
        return []
    out: List[str] = []
    for tok in _WORD_RE.findall(text.lower()):
        tok = tok.strip("_")
        if len(tok) < 3:
            continue
        if tok in STOP_WORDS:
            continue
        out.append(tok)
    return out


# --- Сбор документов -----------------------------------------------------------
def _record_to_text(rec: Dict[str, Any], max_len: int = 1200) -> str:
    """Компактное текстовое представление записи JSONL (агентский журнал)."""
    parts: List[str] = []
    for k, v in rec.items():
        if v is None:
            continue
        if isinstance(v, str):
            v = v.strip()
            if v:
                parts.append(f"{k}: {v[:300]}")
        elif isinstance(v, (dict, list)):
            try:
                s = json.dumps(v, ensure_ascii=False)[:400]
            except Exception:
                s = str(v)[:400]
            parts.append(f"{k}: {s}")
        else:
            parts.append(f"{k}: {v}")
    text = "\n".join(parts)
    return text[:max_len]


def _journal_docs(path: Path, kind: str, title_prefix: str, max_records: int = 300) -> List[Dict[str, str]]:
    """Читает JSONL-журнал агента и возвращает список документов (последние записи)."""
    docs: List[Dict[str, str]] = []
    if not path.is_file():
        return docs
    try:
        lines = [ln for ln in path.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
    except Exception:
        return docs
    lines = lines[-max_records:]
    for i, line in enumerate(lines):
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(rec, dict):
            continue
        text = _record_to_text(rec)
        if not text:
            continue
        docs.append({
            "id": f"{kind}:{path.name}:{i}",
            "title": f"{title_prefix} #{i + 1}",
            "source": path.name,
            "kind": kind,
            "text": text,
        })
    return docs


def collect_documents() -> List[Dict[str, str]]:
    """Собирает все документы базы знаний из трёх источников."""
    docs: List[Dict[str, str]] = []
    seen: set = set()

    def add(doc: Dict[str, str]) -> None:
        if doc["id"] in seen or not doc["text"]:
            return
        seen.add(doc["id"])
        docs.append(doc)

    # 1) Документация: deploy/*.md + README.md + AGENTS.md
    deploy_dir = _ROOT / "deploy"
    if deploy_dir.is_dir():
        for p in sorted(deploy_dir.glob("*.md")):
            text = _read_text(p)
            if text:
                add({
                    "id": f"doc:{p.name}",
                    "title": p.stem,
                    "source": f"deploy/{p.name}",
                    "kind": "doc",
                    "text": text,
                })
    for name in ("README.md", "AGENTS.md"):
        p = _ROOT / name
        if p.is_file():
            text = _read_text(p)
            if text:
                add({
                    "id": f"doc:{name}",
                    "title": name,
                    "source": name,
                    "kind": "doc",
                    "text": text,
                })

    # 2) Витрина AI Helper (sites/ai)
    sites_ai = _ROOT / "sites" / "ai"
    if sites_ai.is_dir():
        for p in sorted(sites_ai.iterdir()):
            if not p.is_file() or p.suffix not in (".html", ".js", ".md", ".txt"):
                continue
            raw = _read_text(p)
            if not raw:
                continue
            text = _html_to_text(raw) if p.suffix == ".html" else raw
            if text:
                add({
                    "id": f"showcase:{p.name}",
                    "title": f"Витрина AI Helper — {p.name}",
                    "source": f"sites/ai/{p.name}",
                    "kind": "showcase",
                    "text": text,
                })

    # 3) История агентов (JSONL в DATA_DIR)
    journal_specs = [
        ("ops_advisor_recommendations.jsonl", "history", "Рекомендация инфра-советника"),
        ("seo_recommendations.jsonl", "history", "SEO-аудит"),
        ("content_drafts.jsonl", "history", "Черновик контента"),
        ("support_tickets.jsonl", "history", "Тикет поддержки"),
        ("widget_leads.jsonl", "history", "Лид из виджета"),
        ("public_feedback.jsonl", "history", "Отзыв с платформы"),
        ("system_incidents.jsonl", "history", "Инцидент системы"),
    ]
    for fname, kind, title_prefix in journal_specs:
        for doc in _journal_docs(DATA_DIR / fname, kind, title_prefix):
            add(doc)

    return docs


# --- TF-IDF индекс -------------------------------------------------------------
def build_index(chunks: List[Dict[str, Any]]) -> tuple[Dict[str, List[List[int]]], Dict[str, float]]:
    """Строит inverted index {term: [[doc_idx, tf], ...]} и idf {term: float}."""
    index: Dict[str, List[List[int]]] = {}
    for doc_idx, chunk in enumerate(chunks):
        tf: Dict[str, int] = {}
        for term in tokenize(chunk.get("text", "")):
            tf[term] = tf.get(term, 0) + 1
        for term, count in tf.items():
            index.setdefault(term, []).append([doc_idx, count])
    n = len(chunks)
    idf: Dict[str, float] = {}
    for term, postings in index.items():
        df = len(postings)
        idf[term] = math.log((n + 1) / (df + 1)) + 1.0
    return index, idf


def rebuild() -> Dict[str, Any]:
    """Полный цикл: сбор документов → чанки → TF-IDF → сохранение индекса."""
    started = time.time()
    docs = collect_documents()
    chunks: List[Dict[str, Any]] = []
    for doc in docs:
        for i, chunk in enumerate(chunk_text(doc["text"])):
            chunks.append({
                "id": f"{doc['id']}#{i}",
                "title": doc["title"],
                "source": doc["source"],
                "kind": doc["kind"],
                "text": chunk,
                "len": len(chunk),
            })
    index, idf = build_index(chunks)
    data = {
        "version": 1,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "n_docs": len(chunks),
        "docs": chunks,
        "index": index,
        "idf": idf,
    }
    try:
        INDEX_FILE.parent.mkdir(parents=True, exist_ok=True)
        INDEX_FILE.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    except Exception as exc:
        return {"ok": False, "error": f"не удалось записать индекс: {exc}"}
    _log(f"rebuild done: {len(chunks)} chunks from {len(docs)} sources, {len(index)} terms")
    return {
        "ok": True,
        "n_docs": len(chunks),
        "n_sources": len(docs),
        "n_terms": len(index),
        "duration_s": round(time.time() - started, 2),
        "index_file": str(INDEX_FILE),
    }


_INDEX_CACHE: Optional[Dict[str, Any]] = None


def _load_index() -> Optional[Dict[str, Any]]:
    """Лениво загружает индекс (кэширует в памяти процесса)."""
    global _INDEX_CACHE
    if _INDEX_CACHE is not None:
        return _INDEX_CACHE
    if not INDEX_FILE.is_file():
        return None
    try:
        data = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
        _INDEX_CACHE = data
        return data
    except Exception as exc:
        _log(f"index load error: {exc}")
        return None


def search(query: str, top_k: int = 5, include_text: bool = False) -> List[Dict[str, Any]]:
    """TF-IDF поиск по индексу. Возвращает список hits (top_k, отсортированы по score)."""
    data = _load_index()
    if not data:
        return []
    tokens = tokenize(query)
    if not tokens:
        return []
    docs = data.get("docs") or []
    index = data.get("index") or {}
    idf = data.get("idf") or {}
    scores: Dict[int, float] = {}
    for term in tokens:
        wq = idf.get(term)
        if not wq:
            continue
        for doc_idx, tf in index.get(term, []):
            if doc_idx >= len(docs):
                continue
            scores[doc_idx] = scores.get(doc_idx, 0.0) + wq * wq * tf
    ranked: List[tuple[float, int, Dict[str, Any]]] = []
    for doc_idx, score in scores.items():
        doc = docs[doc_idx]
        norm = math.sqrt(max(int(doc.get("len") or 1), 1))
        ranked.append((score / norm, doc_idx, doc))
    ranked.sort(key=lambda x: -x[0])
    hits: List[Dict[str, Any]] = []
    for score, _doc_idx, doc in ranked[:top_k]:
        text = doc.get("text", "")
        hit = {
            "doc_id": doc.get("id"),
            "title": doc.get("title"),
            "source": doc.get("source"),
            "kind": doc.get("kind"),
            "score": round(score, 4),
            "preview": text[:300],
        }
        if include_text:
            hit["text"] = text[:2000]
        hits.append(hit)
    return hits


# --- Ответ DeepSeek по контексту (grounded RAG) --------------------------------
KB_SYSTEM_PROMPT = """Ты — база знаний платформы AI Helper.
Отвечай по-русски, кратко и по делу, опираясь ТОЛЬКО на предоставленные фрагменты
базы знаний (контекст). НЕ выдумывай факты, которых нет в контексте.
Если ответа в контексте нет — так прямо и скажи (не сочиняй).
В конце ответа перечисли источники, на которые опирался (имена файлов из [Источник: ...]).
Используй простой текст, без лишней markdown-разметки."""


def ask(query: str, top_k: int = 5) -> Dict[str, Any]:
    """Поиск по базе + ответ DeepSeek с цитатами источников."""
    data = _load_index()
    if not data:
        return {"ok": False, "error": "Индекс базы знаний не построен. Запусти: python knowledge_base.py rebuild"}
    hits = search(query, top_k=top_k, include_text=True)
    if not hits:
        return {"ok": False, "error": "По запросу ничего не найдено в базе знаний"}
    try:
        import ops_advisor as oa
    except Exception as exc:
        return {"ok": False, "error": f"ops_advisor недоступен: {exc}"}
    context = []
    for h in hits:
        context.append(f"[Источник: {h['source']} — {h['title']}]\n{h.get('text', '')}")
    user_text = (
        f"Вопрос: {query}\n\n"
        "Контекст (фрагменты базы знаний):\n\n"
        + "\n\n---\n\n".join(context)
        + "\n\nДай ответ по-русски, опираясь только на контекст, и в конце перечисли источники."
    )
    res = oa._deepseek_think(KB_SYSTEM_PROMPT, user_text, max_tokens=1200)
    return {
        "ok": res.get("ok"),
        "answer": res.get("text", "") if res.get("ok") else "",
        "model": res.get("model"),
        "error": res.get("error"),
        "query": query,
        "hits": [{"title": h["title"], "source": h["source"], "score": h["score"]} for h in hits],
    }


# --- Статистика ----------------------------------------------------------------
def stats() -> Dict[str, Any]:
    """Статистика базы знаний (источники, число чанков, терминов)."""
    data = _load_index()
    if not data:
        return {"built": False, "error": "Индекс не построен — запусти rebuild", "n_docs": 0, "n_terms": 0}
    docs = data.get("docs") or []
    sources = sorted({d.get("source", "") for d in docs if d.get("source")})
    by_kind: Dict[str, int] = {}
    for d in docs:
        k = d.get("kind", "?")
        by_kind[k] = by_kind.get(k, 0) + 1
    return {
        "built": True,
        "built_at": data.get("built_at"),
        "n_docs": len(docs),
        "n_sources": len(sources),
        "n_terms": len(data.get("index") or {}),
        "sources": sources,
        "by_kind": by_kind,
    }


# --- CLI -----------------------------------------------------------------------
def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    import argparse
    p = argparse.ArgumentParser(description="База знаний платформы AI Helper (RAG, чистый stdlib)")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("rebuild", help="собрать документы и построить TF-IDF индекс")
    sub.add_parser("stats", help="статистика базы знаний")

    p_search = sub.add_parser("search", help="TF-IDF поиск (без LLM)")
    p_search.add_argument("query")
    p_search.add_argument("--top-k", type=int, default=5)

    p_ask = sub.add_parser("ask", help="поиск + ответ DeepSeek по контексту")
    p_ask.add_argument("query")
    p_ask.add_argument("--top-k", type=int, default=5)

    args = p.parse_args()

    if args.cmd == "rebuild":
        print(json.dumps(rebuild(), ensure_ascii=False, indent=2))
        return 0
    if args.cmd == "stats":
        print(json.dumps(stats(), ensure_ascii=False, indent=2))
        return 0
    if args.cmd == "search":
        hits = search(args.query, top_k=max(1, args.top_k))
        print(json.dumps({"query": args.query, "count": len(hits), "hits": hits}, ensure_ascii=False, indent=2))
        return 0
    if args.cmd == "ask":
        result = ask(args.query, top_k=max(1, args.top_k))
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result.get("ok") else 1
    p.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
