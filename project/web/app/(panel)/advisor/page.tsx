"use client";

import { useCallback, useEffect, useState } from "react";
import {
  OpsAdvisorHistoryItem,
  OpsAdvisorReport,
  listOpsAdvisorHistory,
  runOpsAdvisor,
} from "@/lib/api";

export default function AdvisorPage() {
  const [report, setReport] = useState<OpsAdvisorReport | null>(null);
  const [history, setHistory] = useState<OpsAdvisorHistoryItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const loadHistory = useCallback(() => {
    listOpsAdvisorHistory(20)
      .then((h) => setHistory(h.items || []))
      .catch(() => {
        /* журнал — не критично */
      });
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const run = async (focus: "" | "memory") => {
    setBusy(focus || "full");
    setError("");
    setLoading(true);
    try {
      const r = await runOpsAdvisor(focus);
      setReport(r);
      loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось запустить советник");
    } finally {
      setBusy("");
      setLoading(false);
    }
  };

  const llmOk = report?.llm?.ok;
  const advice = report?.advice || "";

  return (
    <>
      <div className="page-head">
        <h1>ИИ-советник по инфраструктуре</h1>
        <p>
          Read-only агент: собирает снапшот сервера (метрики, docker, nginx,
          инциденты) и просит DeepSeek дать диагноз <strong>P0/P1/P2</strong> с
          конкретными командами. Ничего не меняет — только предлагает.
        </p>
        <div className="hero-actions" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
          <button
            className="btn small"
            type="button"
            onClick={() => run("")}
            disabled={!!busy}
          >
            {busy === "full" ? "Анализирую…" : "Запустить анализ"}
          </button>
          <button
            className="btn ghost small"
            type="button"
            onClick={() => run("memory")}
            disabled={!!busy}
          >
            {busy === "memory" ? "Анализирую…" : "Фокус: память/диск"}
          </button>
        </div>
      </div>

      {error ? (
        <p className="muted" style={{ color: "#c44" }}>
          {error}
        </p>
      ) : null}

      {loading && !report ? (
        <div className="panel" style={{ padding: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            {busy
              ? "DeepSeek анализирует снапшот… это может занять 30–60 секунд."
              : "Загрузка…"}
          </p>
        </div>
      ) : null}

      {report ? (
        <>
          <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <span
                className="status-pill"
                style={{
                  background: llmOk ? "rgba(46,160,67,0.15)" : "rgba(200,60,60,0.15)",
                }}
              >
                <span className="dot" />
                {llmOk ? "Диагноз получен" : "Ошибка LLM"}
              </span>
              {report.ts ? <span className="muted mono">{report.ts}</span> : null}
              {report.focus ? (
                <span className="muted">фокус: {report.focus || "полный"}</span>
              ) : null}
              {typeof report.duration_s === "number" ? (
                <span className="muted">⏱ {report.duration_s}s</span>
              ) : null}
              {report.llm?.model ? (
                <span className="muted mono" style={{ fontSize: "0.8rem" }}>
                  {report.llm.model}
                </span>
              ) : null}
            </div>
          </div>

          {!llmOk && report.llm?.error ? (
            <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
              <p className="muted" style={{ color: "#c44", margin: 0, whiteSpace: "pre-wrap" }}>
                {report.llm.error}
              </p>
            </div>
          ) : null}

          {advice ? (
            <div className="panel" style={{ padding: 16, marginBottom: 24 }}>
              <h2 style={{ marginTop: 0, fontSize: "1.1rem" }}>Диагноз</h2>
              <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{advice}</p>
            </div>
          ) : null}

          <details style={{ marginBottom: 24 }}>
            <summary className="muted" style={{ cursor: "pointer" }}>
              Снапшот (сырые данные)
            </summary>
            <pre
              className="mono"
              style={{
                marginTop: 8,
                padding: 12,
                background: "rgba(127,127,127,0.08)",
                borderRadius: 8,
                overflow: "auto",
                fontSize: "0.8rem",
              }}
            >
              {JSON.stringify(report.snapshot, null, 2)}
            </pre>
          </details>
        </>
      ) : null}

      <h2 style={{ fontSize: "1.15rem" }}>Журнал рекомендаций</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        История ответов советника (<span className="mono">ops_advisor_recommendations.jsonl</span>)
      </p>
      {!history.length ? (
        <div className="panel" style={{ padding: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            Пока пусто. Запусти анализ, чтобы появилась первая запись.
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {history.map((it, idx) => (
            <article key={`${it.ts}-${idx}`} className="panel" style={{ padding: 14 }}>
              <div className="muted" style={{ fontSize: "0.85rem", marginBottom: 6 }}>
                {it.ts || "—"}
                {it.focus ? ` · фокус: ${it.focus}` : ""}
                {it.model ? ` · ${it.model}` : ""}
              </div>
              <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{it.advice}</p>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
