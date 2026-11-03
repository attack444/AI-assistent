// DeepInfra preflight: ключ есть, но баланс 0 → модели недоступны (no_balance).
// Баланс проверяется gateway'ем (/v1/me), web получает статус через /models.
jest.mock("../../llm-gateway/src/providers/deepinfra", () => ({
  getBalance: jest.fn(),
  complete: jest.fn(),
  completeStream: jest.fn(),
}));

const deepinfra = require("../../llm-gateway/src/providers/deepinfra");
const gateway = require("../../llm-gateway/src/gateway");

function deepinfraStatus() {
  return gateway.getModelsStatus().find((m) => m.provider === "deepinfra");
}

describe("DeepInfra balance preflight", () => {
  beforeAll(() => {
    process.env.DEEPINFRA_API_KEY = "test-key";
  });

  test("нулевой баланс → available=false, reason=no_balance", async () => {
    deepinfra.getBalance.mockResolvedValue(0);
    await gateway.refreshDeepInfraBalance({ force: true });
    expect(deepinfraStatus()).toMatchObject({ available: false, reason: "no_balance" });
  });

  test("положительный баланс → модель доступна", async () => {
    deepinfra.getBalance.mockResolvedValue(12.5);
    await gateway.refreshDeepInfraBalance({ force: true });
    expect(deepinfraStatus().available).toBe(true);
  });

  test("сеть упала после подтверждённого нуля — не сбрасываем no_balance", async () => {
    deepinfra.getBalance.mockResolvedValue(0);
    await gateway.refreshDeepInfraBalance({ force: true });
    deepinfra.getBalance.mockRejectedValue(new Error("network"));
    await gateway.refreshDeepInfraBalance({ force: true });
    expect(deepinfraStatus()).toMatchObject({ available: false, reason: "no_balance" });
  });
});
