const { AgentBudget } = require("../src/agentBudget");

describe("AgentBudget", () => {
  test("стартует пустым", () => {
    const b = new AgentBudget();
    const r = b.report();
    expect(r.steps).toBe(0);
    expect(r.totalTokens).toBe(0);
    expect(r.costRub).toBe(0);
    expect(r.exceeded).toBeNull();
  });

  test("суммирует шаги и токены", () => {
    const b = new AgentBudget();
    b.addStep({ promptTokens: 100, outputTokens: 50, costRub: 0.1 });
    b.addStep({ promptTokens: 200, outputTokens: 80, costRub: 0.2 });
    const r = b.report();
    expect(r.steps).toBe(2);
    expect(r.promptTokens).toBe(300);
    expect(r.outputTokens).toBe(130);
    expect(r.totalTokens).toBe(430);
    expect(r.costRub).toBeCloseTo(0.3, 4);
  });

  test("превышает max_steps", () => {
    const b = new AgentBudget({ maxSteps: 2 });
    b.addStep({});
    b.addStep({});
    const res = b.addStep({});
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("max_steps");
    expect(b.isExceeded()).toBe(true);
  });

  test("превышает max_cost", () => {
    const b = new AgentBudget({ maxCostRub: 0.5 });
    const res = b.addStep({ costRub: 0.6 });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("max_cost");
  });

  test("report содержит историю", () => {
    const b = new AgentBudget();
    b.addStep({ promptTokens: 10, outputTokens: 5, costRub: 0.01, tool: "read_file" });
    const r = b.report();
    expect(r.history.length).toBe(1);
    expect(r.history[0].tool).toBe("read_file");
  });
});
