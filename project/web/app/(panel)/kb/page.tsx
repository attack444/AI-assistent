"use client";

import { useCallback, useEffect, useState } from "react";
import {
  KbAskResult,
  KbHit,
  KbSearchResult,
  KbStatsResult,
  kbAsk,
  kbRebuild,
  kbSearch,
  kbStats,
} from "@/lib/api";

const EXAMPLE_QUERIES = [
  "как включить https на сайте",
  "как задеплоить сайт",
  "настройка smtp почты",
  "как сбросить пароль wp",
  "деплой статики и виджет",
];

export default function KnowledgeBasePage() {
  const [query, setQuery] = useState("");
  const [stats, setStats] = useState<KbStatsResult | null>(null);
  const [search, setSearch] = useState<KbSearchResult | null>(null);
  const [ask, setAsk] = useState<KbAskResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const loadStats = useCallback(() => {
    kbStats()
      .then((s) => setStats(s))
      .catch(() => {
        /* статистика — не критично */
      });
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const runSearch = async (q: string) => {
    if (!q.trim()) return;
    setBusy("search");
    setError("");
    setSearch(null);
    setAsk(null);
    try {
      const r = await kbSearch(q.trim(), 8);
      setSearch(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка поиска");
    } finally {
      setBusy("");
    }
  };

  const runAsk = async (q: string) => {
    if (!q.trim()) return;
    setBusy("ask");
    setError("");
    setSearch(null);
    setAsk(null);
    try {
      const r = await kbAsk(q.trim(), 5);
      setAsk(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка запроса к DeepSeek");
    } finally {
      setBusy("");
    }
  };

  const onRebuild = async () => {
    setBusy("rebuild");
    setError("");
    try {
      const r = await kbRebuild();
      setStats(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка пересборки");
    } finally {
      setBusy("");
    }
  };

  const built = !!stats?.built;

  return (
    <>
      <div className="page-head">
        <h1>База знаний платформы</h1>
        <p>
          RAG по документации (<span className="mono">deploy/*.md</span>), истории агентов и{" "}
          <span className="mono">sites/ai</span>. Поиск — TF-IDF (мгновенный, без LLM), ответ —
          DeepSeek по найденному контексту с цитатами источников.
        </p>
        <div className="hero-actions" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
          <button className="btn ghost small" type="button" onClick={onRebuild} disabled={!!busy}>
            {busy === "rebuild" ? "Пересобираю…" : "Пересобрать индекс"}
          </button>
        </div>
      </div>

      <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") runSearch(query);
            }}
            placeholder="Например: как включить https на сайте"
            style={{ flex: "1 1 280px", minWidth: 220 }}
          />
          <button
            className="btn small"
            type="button"
            onClick={() => runSearch(query)}
            disabled={!!busy || !query.trim()}
          >
            {busy === "search" ? "Ищу…" : "Поиск"}
          </button>
          <button
            className="btn small"
            type="button"
            onClick={() => runAsk(query)}
            disabled={!!busy || !query.trim()}
          >
            {busy === "ask" ? "DeepSeek отвечает…" : "Спросить AI"}
          </button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          {EXAMPLE_QUERIES.map((q) => (
            <button
              key={q}
              className="btn ghost small"
              type="button"
              onClick={() => {
                setQuery(q);
                runSearch(q);
              }}
              disabled={!!busy}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className="muted" style={{ color: "#c44" }}>
          {error}
        </p>
      ) : null}

      <div className="panel" style={{ padding: 14, marginBottom: 16 }}>
        <h2 style={{ marginTop: 0, fontSize: "1.05rem" }}>Статистика базы</h2>
        {stats?.built ? (
          <div className="muted" style={{ display: "flex", gap: 16, flexWrap: "wrap", margin: 0 }}>
            <span>🗂 чанков: <strong>{stats.n_docs ?? 0}</strong></span>
            <span>📚 источников: <strong>{stats.n_sources ?? 0}</strong></span>
            <span>🔤 терминов: <strong>{stats.n_terms ?? 0}</strong></span>
            <span>🕒 собрано: <span className="mono">{stats.built_at || "—"}</span></span>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {stats?.error || "Загрузка…"} Индекс ещё не собран — нажми «Пересобрать индекс».
          </p>
        )}
      </div>

      {ask ? (
        <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <span
              className="status-pill"
              style={{ background: ask.ok ? "rgba(46,160,67,0.15)" : "rgba(200,60,60,0.15)" }}
            >
              <span className="dot" />
              {ask.ok ? "Ответ получен" : "Ошибка"}
            </span>
            {ask.model ? <span className="muted mono" style={{ fontSize: "0.8rem" }}>{ask.model}</span> : null}
          </div>
          {!ask.ok && ask.error ? (
            <p className="muted" style={{ color: "#c44", whiteSpace: "pre-wrap" }}>{ask.error}</p>
          ) : null}
          {ask.answer ? (
            <p style={{ whiteSpace: "pre-wrap", marginTop: 10 }}>{ask.answer}</p>
          ) : null}
          {ask.hits?.length ? (
            <div className="muted" style={{ fontSize: "0.85rem", marginTop: 8 }}>
              Источники: {ask.hits.map((h) => h.source).filter(Boolean).join(", ")}
            </div>
          ) : null}
        </div>
      ) : null}

      <h2 style={{ fontSize: "1.15rem" }}>{busy === "search" ? "Ищу…" : "Результаты поиска"}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        TF-IDF по чанкам базы знаний — мгновенный поиск без LLM.
      </p>
      {search && !search.hits?.length ? (
        <div className="panel" style={{ padding: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            Ничего не найдено по «{search.query}». Попробуй другой запрос.
          </p>
        </div>
      ) : null}
      {search?.hits?.length ? (
        <div style={{ display: "grid", gap: 10 }}>
          {search.hits.map((hit: KbHit, idx: number) => (
            <article key={`${hit.doc_id}-${idx}`} className="panel" style={{ padding: 14 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ fontSize: "0.95rem" }}>{hit.title || hit.source}</strong>
                <span className="muted mono" style={{ fontSize: "0.8rem" }}>
                  {hit.source}
                </span>
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  score {hit.score?.toFixed?.(4) ?? hit.score}
                </span>
              </div>
              <p className="muted" style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", fontSize: "0.9rem" }}>
                {hit.preview}
              </p>
            </article>
          ))}
        </div>
      ) : null}
      {!built && !search ? (
        <div className="panel" style={{ padding: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            База ещё не собрана. Нажми «Пересобрать индекс», затем ищи.
          </p>
        </div>
      ) : null}
    </>
  );
}
