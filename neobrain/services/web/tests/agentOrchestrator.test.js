const { AgentBudget } = require("../src/agentBudget");
const { AgentTrace } = require("../src/agentTrace");
const { runAgentLoop } = require("../src/agentOrchestrator");

function makeMockLLM(responses) {
  let idx = 0;
  return {
    complete: async () => {
      const r = responses[idx++] || responses[responses.length - 1];
      return { text: r.text, model: "mock", promptTokens: 10, outputTokens: 5, costRub: 0.001 };
    },
    completeStream: async function* () {
      const r = responses[idx++] || responses[responses.length - 1];
      for (const ch of (r.text || "").split("")) yield { type: "delta", delta: ch };
      yield { type: "done", model: "mock", promptTokens: 10, outputTokens: 5, costRub: 0.001 };
    },
  };
}

function makeBudget() { return new AgentBudget({ maxSteps: 5, maxCostRub: 1 }); }
function makeTrace() { return new AgentTrace({ userId: "u1" }); }

describe("agentOrchestrator", () => {
  test("простой ответ без tool call (non-stream)", async () => {
    const llm = makeMockLLM([{ text: "Привет! Как дела?" }]);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Привет" }],
      budget: makeBudget(), trace: makeTrace(), useStream: false,
    });
    expect(r.fullText).toBe("Привет! Как дела?");
    expect(r.error).toBeUndefined();
    expect(r.budget.steps).toBe(1);
    expect(r.trace.events.length).toBeGreaterThanOrEqual(1); // llm_call (start — в контроллере)
  });

  test("tool call → результат → финальный ответ", async () => {
    const llm = makeMockLLM([
      { text: '{"tool": "list_files", "args": {"path": "."}}' },
      { text: "Вот список файлов." },
    ]);
    const tmpDir = require("os").tmpdir();
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Покажи файлы" }],
      projectDir: tmpDir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false, // без verify, чтобы тест был быстрым
    });
    expect(r.fullText).toBe("Вот список файлов.");
    expect(r.budget.steps).toBe(2);
  });

  test("streaming: события delta идут в onEvent", async () => {
    const llm = makeMockLLM([{ text: "Hello world" }]);
    const events = [];
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Say hello" }],
      budget: makeBudget(), trace: makeTrace(),
      useStream: true,
      onEvent: (ev) => events.push(ev.type),
    });
    expect(r.fullText).toBe("Hello world");
    expect(events).toContain("delta");
  });

  test("бюджет прерывает цикл", async () => {
    const llm = makeMockLLM([{ text: '{"tool": "list_files", "args": {"path": "."}}' }]);
    const tmpDir = require("os").tmpdir();
    const budget = new AgentBudget({ maxSteps: 1, maxCostRub: 1 });
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "x" }],
      projectDir: tmpDir,
      budget, trace: makeTrace(), useStream: false,
      strictValidation: false,
    });
    expect(r.error).toMatch(/budget_exceeded/);
  });

  test("ошибка LLM → возвращает error", async () => {
    const llm = { complete: async () => { throw new Error("network fail"); } };
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "x" }],
      budget: makeBudget(), trace: makeTrace(), useStream: false,
    });
    expect(r.error).toMatch(/network fail/);
  });
});
