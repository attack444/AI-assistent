const { pickModel } = require("../src/agentModelRouter");

describe("agentModelRouter", () => {
  test("paid + agent → claude (smart)", () => {
    const r = pickModel({ taskType: "agent", userTier: "paid" });
    expect(r.model).toBe("claude-3-5-sonnet");
    expect(r.reason).toMatch(/preferred_smart/);
  });

  test("paid + meta-gen → deepseek (cheap)", () => {
    const r = pickModel({ taskType: "meta-gen", userTier: "paid" });
    expect(r.model).toBe("deepseek-chat");
    expect(r.reason).toMatch(/preferred_cheap/);
  });

  test("free + agent → deepseek (не даёт claude гостям)", () => {
    const r = pickModel({ taskType: "agent", userTier: "free" });
    expect(r.model).toBe("deepseek-chat");
  });

  test("guest + agent → deepseek (не даёт claude гостям)", () => {
    const r = pickModel({ taskType: "agent", userTier: "guest" });
    expect(r.model).toBe("deepseek-chat");
  });

  test("free + forceModel Claude → deepseek (tier нельзя обойти)", () => {
    const r = pickModel({
      taskType: "agent",
      userTier: "free",
      forceModel: "claude-3-5-sonnet",
      availableModels: [
        { id: "deepseek-chat", available: true },
        { id: "claude-3-5-sonnet", available: true },
      ],
    });
    expect(r.model).toBe("deepseek-chat");
    expect(r.reason).not.toBe("user_choice");
  });

  test("forceModel доступна → берём её", () => {
    const r = pickModel({
      taskType: "agent",
      userTier: "paid",
      forceModel: "deepseek-chat",
      availableModels: [
        { id: "deepseek-chat", available: true },
        { id: "claude-3-5-sonnet", available: true },
      ],
    });
    expect(r.model).toBe("deepseek-chat");
    expect(r.reason).toBe("user_choice");
  });

  test("forceModel недоступна → fallback", () => {
    const r = pickModel({
      taskType: "agent",
      userTier: "paid",
      forceModel: "claude-3-5-sonnet",
      availableModels: [
        { id: "deepseek-chat", available: true },
        { id: "claude-3-5-sonnet", available: false },
      ],
    });
    expect(r.model).toBe("deepseek-chat");
  });

  test("paid + agent, claude недоступен → deepseek", () => {
    const r = pickModel({
      taskType: "agent",
      userTier: "paid",
      availableModels: [
        { id: "claude-3-5-sonnet", available: false },
        { id: "deepseek-chat", available: true },
      ],
    });
    expect(r.model).toBe("deepseek-chat");
  });

  test("всё недоступно → mock", () => {
    const r = pickModel({
      taskType: "agent",
      userTier: "paid",
      availableModels: [
        { id: "claude-3-5-sonnet", available: false },
        { id: "deepseek-chat", available: false },
        { id: "mock", available: true },
      ],
    });
    expect(r.model).toBe("mock");
    expect(r.reason).toBe("preferred_mock");
  });
});
