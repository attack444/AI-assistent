const { AgentTrace } = require("../src/agentTrace");

describe("AgentTrace", () => {
  test("пишет события", () => {
    const t = new AgentTrace({ userId: "u1", projectId: "p1" });
    t.plan(["прочитать файл", "исправить"]);
    t.llmCall({ model: "mock", promptTokens: 100, outputTokens: 50, costRub: 0.05 });
    t.toolCall("read_file", { path: "index.html" }, { ok: true }, 12);
    t.verify({ ok: true, errors: [] });
    const json = t.toJSON();
    expect(json.events.length).toBe(4);
    expect(json.events[0].type).toBe("plan");
    expect(json.events[1].type).toBe("llm_call");
    expect(json.events[2].type).toBe("tool_call");
    expect(json.events[2].tool).toBe("read_file");
    expect(json.events[3].type).toBe("verify");
  });

  test("обрезает длинные аргументы", () => {
    const t = new AgentTrace();
    const longStr = "a".repeat(500);
    t.toolCall("write_file", { content: longStr }, { ok: true }, 1);
    const ev = t.toJSON().events[0];
    expect(ev.args.content.length).toBeLessThan(250);
    expect(ev.args.content.endsWith("...")).toBe(true);
  });

  test("записывает ошибки инструментов", () => {
    const t = new AgentTrace();
    t.toolCall("write_file", { path: "x" }, { ok: false, error: "denied" }, 5);
    const ev = t.toJSON().events[0];
    expect(ev.ok).toBe(false);
    expect(ev.error).toBe("denied");
  });
});
