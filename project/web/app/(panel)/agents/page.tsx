"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AgentActionItem,
  AgentDef,
  AgentUsageItem,
  AgentsStatus,
  AgentsUsage,
  getAgentsStatus,
  getAgentUsage,
  listAgentActions,
  toggleAgent,
} from "@/lib/api";

type ActionKey = "agent_toggle" | "approve" | "cancel" | "agent_plan" | "agent_exec" | "content_audit_apply" | string;

const KIND_LABELS: Record<ActionKey, string> = {
  agent_toggle: "Переключение агента",
  approve: "Подтверждение",
  cancel: "Отмена",
  agent_plan: "План агента",
  agent_exec: "Выполнение агентом",
  content_audit_apply: "Применение правок аудита",
};

function kindLabel(k: string): string {
  return KIND_LABELS[k] || k;
}

export default function AgentsPage() {
  const [status, setStatus] = useState<AgentsStatus | null>(null);
  const [actions, setActions] = useState<AgentActionItem[]>([]);
  const [usage, setUsage] = useState<AgentsUsage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    Promise.all([getAgentsStatus(), listAgentActions(60), getAgentUsage(200)])
      .then(([st, ac, us]) => {
        setStatus(st);
        setActions(ac.items || []);
        setUsage(us);
      })
      .catch((e: Error) => setError(e.message || "Не удалось загрузить"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onToggle = async (agent: AgentDef, next: boolean) => {
    setBusy(agent.id);
    setError("");
    try {
      const r = await toggleAgent(agent.id, next);
      setStatus((s) => (s ? { ...s, agents: r.agents } : s));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка переключения");
    } finally {
      setBusy("");
    }
  };

  const summaryRows = usage?.summary ? Object.entries(usage.summary) : [];
  const totals = usage?.totals;

  return (
    <>
      <div className="page-head">
        <h1>Агенты</h1>
        <p>
          Управление автономными агентами: <strong>VK-бот</strong> (двусторонняя
          связь и исполнение задач) и <strong>контент-аудит</strong> (ежедневная
          проверка сайтов по cron). Здесь же — журнал действий и расходы LLM.
        </p>
        <div className="hero-actions" style={{ marginTop: 12, gap: 8 }}>
          <button
            className="btn ghost small"
            type="button"
            onClick={load}
            disabled={loading || !!busy}
          >
            {loading ? "Обновляю…" : "Обновить"}
          </button>
        </div>
      </div>

      {error ? (
        <p className="muted" style={{ color: "#c44" }}>
          {error}
        </p>
      ) : null}

      {/* ── Список агентов ── */}
      <h2 style={{ fontSize: "1.15rem" }}>Агенты</h2>
      <div style={{ display: "grid", gap: 10, marginBottom: 24 }}>
        {(status?.agents || []).map((a) => (
          <div
            key={a.id}
            className="panel"
            style={{
              padding: "12px 16px",
              display: "grid",
              gridTemplateColumns: "auto 1fr auto",
              gap: 14,
              alignItems: "center",
            }}
          >
            <span
              className="status-pill"
              style={{
                background: a.enabled
                  ? "rgba(46,160,67,0.15)"
                  : "rgba(150,150,150,0.12)",
              }}
            >
              <span className="dot" />
              {a.enabled ? "вкл" : "выкл"}
            </span>
            <div>
              <div>
                {a.name}
                {!a.present ? (
                  <span className="muted" style={{ marginLeft: 8, color: "#c44", fontSize: "0.8rem" }}>
                    (файл не найден)
                  </span>
                ) : null}
              </div>
              <div className="muted" style={{ fontSize: "0.85rem" }}>
                {a.desc}
              </div>
              <div className="muted mono" style={{ fontSize: "0.75rem", marginTop: 2 }}>
                {a.script} · {a.service}
              </div>
            </div>
            <button
              className={`btn small ${a.enabled ? "ghost" : ""}`}
              type="button"
              disabled={!!busy || !a.present}
              onClick={() => onToggle(a, !a.enabled)}
            >
              {busy === a.id
                ? "…"
                : a.enabled
                  ? "Выключить"
                  : "Включить"}
            </button>
          </div>
        ))}
      </div>

      {/* ── Статусы сервисов / cron / черновики ── */}
      <h2 style={{ fontSize: "1.15rem" }}>Статус исполнения</h2>
      <div className="panel" style={{ padding: 16, marginBottom: 24 }}>
        <div style={{ display: "grid", gap: 8 }}>
          {(status?.services || []).map((s) => (
            <div key={s.service} style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <span
                className="status-pill"
                style={{
                  background: s.active
                    ? "rgba(46,160,67,0.15)"
                    : "rgba(200,60,60,0.15)",
                }}
              >
                <span className="dot" />
                {s.active ? "активен" : "не активен"}
              </span>
              <span className="mono">{s.service}</span>
              {s.error ? <span className="muted" style={{ fontSize: "0.8rem", color: "#c44" }}>{s.error}</span> : null}
            </div>
          ))}
          {!status?.services?.length ? (
            <p className="muted" style={{ margin: 0 }}>
              Нет данных о сервисах.
            </p>
          ) : null}
        </div>
        <div style={{ marginTop: 12, borderTop: "1px solid rgba(127,127,127,0.2)", paddingTop: 10 }}>
          <div className="muted" style={{ fontSize: "0.85rem", marginBottom: 4 }}>
            Контент-аудит (cron):
          </div>
          {(status?.cron || []).length ? (
            status!.cron.map((c, i) => (
              <div key={i} className="mono" style={{ fontSize: "0.8rem" }}>
                {c.entry}
              </div>
            ))
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              Cron-запись для content_audit.py не найдена.
            </p>
          )}
        </div>
        {(status?.drafts || []).map((d, i) => (
          <div key={i} style={{ marginTop: 8, fontSize: "0.85rem" }}>
            <span className="muted">Черновики контент-аудита:</span>{" "}
            <strong>{d.pending}</strong> на подтверждении из {d.total} ·{" "}
            <span className="mono" style={{ fontSize: "0.75rem" }}>
              {d.file}
            </span>
          </div>
        ))}
      </div>

      {/* ── Расходы LLM ── */}
      <h2 style={{ fontSize: "1.15rem" }}>Расходы LLM</h2>
      <div className="panel" style={{ padding: 16, marginBottom: 24 }}>
        {totals ? (
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap", marginBottom: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>Вызовов</div>
              <div className="mono">{totals.calls}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>Оценочные токены</div>
              <div className="mono">{Math.round(totals.est_tokens)}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>Секунд работы</div>
              <div className="mono">{Math.round(totals.seconds)}</div>
            </div>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            Расходы пока не зафиксированы.
          </p>
        )}
        {summaryRows.length ? (
          <div style={{ display: "grid", gap: 6 }}>
            {summaryRows.map(([model, s]) => (
              <div
                key={model}
                style={{ display: "flex", gap: 10, alignItems: "center", fontSize: "0.85rem" }}
              >
                <span className="mono">{model}</span>
                <span className="muted">
                  {s.calls} вызовов · ~{Math.round(s.est_tokens)} ток. · {Math.round(s.seconds)}с
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* ── История действий ── */}
      <h2 style={{ fontSize: "1.15rem" }}>История действий</h2>
      <p className="muted" style={{ marginTop: 0, fontSize: "0.85rem" }}>
        Журнал: <span className="mono">{status?.actions_file || "agent_actions.jsonl"}</span>
      </p>
      {!actions.length ? (
        <div className="panel" style={{ padding: 16 }}>
          <p className="muted" style={{ margin: 0 }}>
            Действий пока нет — они появятся после первых задач и подтверждений.
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {actions.map((it, idx) => (
            <article
              key={`${it.at}-${idx}`}
              className="panel"
              style={{ padding: 12, display: "grid", gap: 6 }}
            >
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                {it.at || "—"} · {kindLabel(it.kind || "")}
                {it.agent ? ` · ${it.agent}` : ""}
                {it.task ? ` · задача: ${it.task}` : ""}
                {it.target ? ` · ${it.target}` : ""}
              </div>
              {it.text ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                  {it.text}
                </p>
              ) : null}
              {it.reply ? (
                <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "0.9rem" }}>
                  {it.reply}
                </p>
              ) : null}
              {it.result ? (
                <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "0.9rem" }}>
                  {it.result}
                </p>
              ) : null}
              {it.tools?.length ? (
                <span className="muted mono" style={{ fontSize: "0.75rem" }}>
                  tools: {it.tools.join(", ")}
                </span>
              ) : null}
            </article>
          ))}
        </div>
      )}

      {/* ── Последние вызовы LLM ── */}
      {usage && usage.items && usage.items.length ? (
        <>
          <h2 style={{ fontSize: "1.15rem", marginTop: 24 }}>Последние вызовы LLM</h2>
          <div style={{ display: "grid", gap: 10 }}>
            {usage.items
              .slice()
              .reverse()
              .slice(-15)
              .map((u: AgentUsageItem, idx: number) => (
                <article
                  key={`${u.at}-${idx}`}
                  className="panel"
                  style={{ padding: 12, display: "grid", gap: 4 }}
                >
                  <div className="muted" style={{ fontSize: "0.8rem" }}>
                    {u.at || "—"} · {u.mode || ""} · <span className="mono">{u.model || "?"}</span>
                    {typeof u.duration_s === "number" ? ` · ${Math.round(u.duration_s)}с` : ""}
                    {typeof u.est_tokens === "number" ? ` · ~${Math.round(u.est_tokens)} ток.` : ""}
                  </div>
                  {u.task ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                      {u.task}
                    </p>
                  ) : null}
                </article>
              ))}
          </div>
        </>
      ) : null}
    </>
  );
}
