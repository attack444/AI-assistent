// =============================================================================
//  Sub-agent "Reviewer" (Phase 4.4).
//
//  После того как основной агент записал файл (write_file / edit_file) и
//  verify_code подтвердил синтаксис — запускаем второго LLM-агента,
//  который читает код как человек и ищет:
//    - логические ошибки (неправильные условия, off-by-one)
//    - отсутствие обработки ошибок (нет try/catch, null checks)
//    - проблемы безопасности (SQL injection, XSS, path traversal)
//    - дублирование и плохие практики
//
//  Модель выбирает agentModelRouter по taskType="code-review" — это
//  "smart" (Claude), если доступна, иначе "cheap" (DeepSeek).
//
//  Бюджет: ОТДЕЛЬНЫЙ AgentBudget (не трогает основной) — лимит 0.5₽ /
//  1 шаг / 30с. Если превышен — просто возвращает {ok:false, reason}.
//
//  Не блокирует основной цикл: issues уходят в SSE как subagent_review
//  и в extraFeedback основному агенту (чтобы тот сам подумал, исправлять
//  или нет).
// =============================================================================
const { pickModel } = require("./agentModelRouter");
const { AgentBudget } = require("./agentBudget");

const REVIEWER_PROMPT = `Ты — опытный код-ревьюер. Твоя задача — найти РЕАЛЬНЫЕ проблемы в коде.

Проверяй:
1. ЛОГИКА: неправильные условия, off-by-one, бесконечные циклы, race conditions
2. ОБРАБОТКА ОШИБОК: нет try/catch там где нужно, нет проверок null/undefined
3. БЕЗОПАСНОСТЬ: SQL/command injection, XSS, path traversal, хардкод секретов
4. КАЧЕСТВО: дублирование, магические числа, слишком длинные функции, мёртвый код

НЕ проверяй стиль (отступы, кавычки) — это делает ESLint.
НЕ проверяй синтаксис — это делает парсер.

Верни СТРОГО валидный JSON без markdown-обёртки:
{"issues":[{"severity":"high|medium|low","line":N,"message":"кратко","suggestion":"как исправить"}]}

Если проблем нет: {"issues":[]}
Если код пустой/тривиальный: {"issues":[]}`;

/**
 * Ревью фрагмента кода вторым агентом.
 * @param {object} opts
 * @param {object} opts.llm — модуль llm (complete)
 * @param {string} opts.content — код файла
 * @param {string} opts.filename — путь (для контекста модели)
 * @param {string} [opts.userId]
 * @param {string} [opts.projectId]
 * @returns {Promise<{ok:boolean, issues:Array, model?:string, costRub?:number, durationMs:number, error?:string, reason?:string}>}
 */
async function reviewCode({ llm, content, filename, userId = null, projectId = null }) {
  const startAt = Date.now();
  if (!content || typeof content !== "string" || content.length < 30) {
    return { ok: true, issues: [], reason: "too_short", durationMs: 0 };
  }

  const subBudget = new AgentBudget({ maxSteps: 1, maxCostRub: 0.5, maxDurationMs: 30000 });

  let modelPick;
  try {
    modelPick = pickModel({ taskType: "code-review", userTier: "paid" });
  } catch {
    return { ok: false, error: "pickModel failed", durationMs: Date.now() - startAt, issues: [] };
  }

  const trimmed = content.length > 8000 ? content.slice(0, 8000) + "\n\n[... обрезано, файл слишком большой ...]" : content;
  const messages = [
    { role: "system", content: REVIEWER_PROMPT },
    {
      role: "user",
      content: "Файл: " + filename + "\n\n```\n" + trimmed + "\n```\n\nВерни JSON с issues.",
    },
  ];

  try {
    const r = await llm.complete({
      taskType: "code-review",
      messages,
      userId,
      projectId,
      forceModel: modelPick.model,
      temperature: 0.1,
    });

    const check = subBudget.addStep({
      promptTokens: r.promptTokens || 0,
      outputTokens: r.outputTokens || 0,
      costRub: r.costRub || 0,
    });
    if (!check.ok) {
      return { ok: false, reason: "budget: " + check.reason, durationMs: Date.now() - startAt, issues: [] };
    }

    let parsed = null;
    try {
      const cleaned = (r.text || "").trim().replace(/^```(json)?\n?/, "").replace(/\n?```$/, "").trim();
      parsed = JSON.parse(cleaned);
    } catch {
      return {
        ok: true,
        issues: [],
        parseError: true,
        raw: (r.text || "").slice(0, 200),
        model: r.model,
        costRub: subBudget.costRub,
        durationMs: Date.now() - startAt,
      };
    }

    const rawIssues = Array.isArray(parsed && parsed.issues) ? parsed.issues : [];
    const issues = rawIssues
      .filter((i) => i && typeof i.message === "string")
      .slice(0, 10)
      .map((i) => ({
        severity: ["high", "medium", "low"].includes(i.severity) ? i.severity : "medium",
        line: Number(i.line) || 0,
        message: String(i.message).slice(0, 500),
        suggestion: i.suggestion ? String(i.suggestion).slice(0, 500) : "",
      }));

    return {
      ok: true,
      issues,
      model: r.model,
      costRub: subBudget.costRub,
      durationMs: Date.now() - startAt,
    };
  } catch (err) {
    return { ok: false, error: String(err.message || err).slice(0, 300), issues: [], durationMs: Date.now() - startAt };
  }
}

module.exports = { reviewCode };
