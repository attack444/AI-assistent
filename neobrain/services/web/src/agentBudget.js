// =============================================================================
//  Бюджет задачи агента. Считает токены, стоимость, шаги, время.
//  Не зависит от БД и LLM — чистая логика. Используется в run/runStream.
// =============================================================================

const DEFAULT_LIMITS = {
  maxSteps: 10000,       // фактически без лимита; бюджет ограничивает баланс
  maxCostRub: 1e9,       // ограничение задаётся балансом клиента
  maxDurationMs: 24 * 60 * 60 * 1000, // сутки
};

class AgentBudget {
  constructor(limits = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.startAt = Date.now();
    this.steps = 0;
    this.promptTokens = 0;
    this.outputTokens = 0;
    this.costRub = 0;
    this.exceededReason = null;
    this.history = []; // [{ step, tool, tokens, cost, durationMs }]
  }

  addStep(info = {}) {
    this.steps++;
    this.promptTokens += info.promptTokens || 0;
    this.outputTokens += info.outputTokens || 0;
    this.costRub += info.costRub || 0;
    this.history.push({
      step: this.steps,
      tool: info.tool || null,
      promptTokens: info.promptTokens || 0,
      outputTokens: info.outputTokens || 0,
      costRub: info.costRub || 0,
      durationMs: info.durationMs || 0,
      at: Date.now(),
    });
    return this.check();
  }

  check() {
    if (this.steps > this.limits.maxSteps) {
      this.exceededReason = "max_steps";
      return { ok: false, reason: "max_steps", limit: this.limits.maxSteps };
    }
    if (this.costRub > this.limits.maxCostRub) {
      this.exceededReason = "max_cost";
      return { ok: false, reason: "max_cost", limit: this.limits.maxCostRub, current: this.costRub };
    }
    if (Date.now() - this.startAt > this.limits.maxDurationMs) {
      this.exceededReason = "max_duration";
      return { ok: false, reason: "max_duration", limit: this.limits.maxDurationMs };
    }
    return { ok: true };
  }

  isExceeded() {
    return this.exceededReason !== null;
  }

  elapsedMs() {
    return Date.now() - this.startAt;
  }

  report() {
    return {
      steps: this.steps,
      promptTokens: this.promptTokens,
      outputTokens: this.outputTokens,
      totalTokens: this.promptTokens + this.outputTokens,
      costRub: Math.round(this.costRub * 10000) / 10000,
      durationMs: this.elapsedMs(),
      exceeded: this.exceededReason,
      limits: this.limits,
      history: this.history,
    };
  }
}

module.exports = { AgentBudget, DEFAULT_LIMITS };
