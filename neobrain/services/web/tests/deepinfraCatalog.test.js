// Каталог DeepInfra: только активные text-generation с tools, цена из
// cents_per_*_token конвертируется в USD/1M, id — deepinfra:<name>.
const { toModel } = require("../../llm-gateway/src/deepinfraCatalog");

function raw(over = {}) {
  return {
    model_name: "org/Test-Model",
    type: "text-generation",
    description: "Test model",
    tags: ["openai", "tools", "reasoning"],
    max_tokens: 131072,
    private: 0,
    deprecated: null,
    pricing: { cents_per_input_token: 0.00005, cents_per_output_token: 0.0002 },
    ...over,
  };
}

describe("deepinfraCatalog", () => {
  test("валидная tools-модель маппится в id/цену/контекст", () => {
    const m = toModel(raw());
    expect(m.id).toBe("deepinfra:org/Test-Model");
    expect(m.apiModel).toBe("org/Test-Model");
    expect(m.provider).toBe("deepinfra");
    expect(m.supportsTools).toBe(true);
    expect(m.contextLength).toBe(131072);
    expect(m.usdPer1MInput).toBeCloseTo(0.5);
    expect(m.usdPer1MOutput).toBeCloseTo(2);
    expect(m.tier).toBe("cheap");
    expect(m.tags).toContain("tools");
  });

  test("модель без tools не попадает в каталог агента", () => {
    expect(toModel(raw({ tags: ["openai"] }))).toBeNull();
  });

  test("deprecated/private/не-text-generation отфильтровываются", () => {
    expect(toModel(raw({ deprecated: 123 }))).toBeNull();
    expect(toModel(raw({ private: 1 }))).toBeNull();
    expect(toModel(raw({ type: "embeddings" }))).toBeNull();
  });

  test("дорогая модель получает tier smart", () => {
    const m = toModel(raw({ pricing: { cents_per_input_token: 0.003, cents_per_output_token: 0.015 } }));
    expect(m.usdPer1MOutput).toBeCloseTo(150);
    expect(m.tier).toBe("smart");
  });
});
