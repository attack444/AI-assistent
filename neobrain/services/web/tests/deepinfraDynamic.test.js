// Dynamic DeepInfra model: gateway принимает id deepinfra:<name>, зовёт
// провайдера с apiModel и считает цену по каталогу.
process.env.DEEPINFRA_API_KEY = "test-key";

const catalog = require("../../llm-gateway/src/deepinfraCatalog");
const gateway = require("../../llm-gateway/src/gateway");

const CATALOG = [{
  model_name: "org/Test-Model",
  type: "text-generation",
  description: "Test",
  tags: ["openai", "tools"],
  max_tokens: 131072,
  private: 0,
  deprecated: null,
  pricing: { cents_per_input_token: 0.00005, cents_per_output_token: 0.0002 },
}];

beforeAll(async () => {
  global.fetch = jest.fn(async (url) => {
    if (String(url).includes("/models/list")) {
      return { ok: true, status: 200, json: async () => CATALOG };
    }
    if (String(url).includes("/chat/completions")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: "dynamic answer" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
  await catalog.refresh(true);
});

describe("dynamic DeepInfra model in gateway", () => {
  test("каталог загружен и отдаётся в статусе", () => {
    const st = gateway.getModelsStatus().find((m) => m.id === "deepinfra:org/Test-Model");
    expect(st).toBeTruthy();
    expect(st.label).toBe("org/Test-Model");
    expect(st.contextLength).toBe(131072);
    expect(st.supportsTools).toBe(true);
  });

  test("complete с dynamic forceModel не подменяется fallback", async () => {
    const r = await gateway.complete({
      taskType: "agent",
      messages: [{ role: "user", content: "hi" }],
      forceModel: "deepinfra:org/Test-Model",
    });
    expect(r.model).toBe("deepinfra:org/Test-Model");
    expect(r.text).toBe("dynamic answer");
    expect(r.costRub).toBeGreaterThan(0);
  });
});
