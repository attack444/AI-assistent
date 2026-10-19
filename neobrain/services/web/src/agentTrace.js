// =============================================================================
//  Трассировка шагов агента. Записывает: шаг, инструмент, аргументы, результат,
//  время, ошибки. Используется для отладки и observability.
//  Не пишет в БД — возвращает объект, который можно сохранить или отправить.
// =============================================================================

class AgentTrace {
  constructor(meta = {}) {
    this.meta = meta; // { userId, projectId, instruction, model }
    this.startAt = Date.now();
    this.events = [];
  }

  event(type, data = {}) {
    this.events.push({
      type,
      at: Date.now() - this.startAt,
      ...data,
    });
    return this;
  }

  plan(steps) {
    return this.event("plan", { steps });
  }

  llmCall(info) {
    return this.event("llm_call", {
      model: info.model,
      promptTokens: info.promptTokens,
      outputTokens: info.outputTokens,
      costRub: info.costRub,
    });
  }

  toolCall(toolName, args, result, durationMs) {
    return this.event("tool_call", {
      tool: toolName,
      args: this._trim(args),
      ok: result?.ok !== false,
      error: result?.ok === false ? result.error : undefined,
      durationMs,
    });
  }

  verify(info) {
    return this.event("verify", {
      ok: info.ok,
      errors: info.errors || [],
    });
  }

  error(message) {
    return this.event("error", { message });
  }

  _trim(obj) {
    if (!obj || typeof obj !== "object") return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === "string" && v.length > 200) {
        out[k] = v.slice(0, 200) + "...";
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  toJSON() {
    return {
      meta: this.meta,
      durationMs: Date.now() - this.startAt,
      events: this.events,
    };
  }
}

module.exports = { AgentTrace };
