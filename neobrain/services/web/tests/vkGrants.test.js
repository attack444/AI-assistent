jest.mock("../src/vk-app", () => ({
  miniAppsConfigured: jest.fn(() => true),
  parseLaunchParams: jest.fn((raw) => Object.fromEntries(new URLSearchParams(raw))),
  verifyLaunchParams: jest.fn(() => true),
}));
jest.mock("../src/db", () => ({
  vkGrant: { findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  $transaction: jest.fn(),
}));
jest.mock("../src/controllers/vkPaymentsController", () => ({
  readGrants: jest.fn(),
  writeGrants: jest.fn(),
}));

const vkApp = require("../src/vk-app");
const prisma = require("../src/db");
const vkPayments = require("../src/controllers/vkPaymentsController");
const c = require("../src/controllers/vkGrantsController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.VK_LEGACY_STORAGE_MIGRATE;
  vkApp.miniAppsConfigured.mockReturnValue(true);
  vkApp.verifyLaunchParams.mockReturnValue(true);
});

test("requireVkUser rejects missing/bad signature", () => {
  vkApp.verifyLaunchParams.mockReturnValueOnce(false);
  const r = res();
  const next = jest.fn();
  c.requireVkUser({ body: { params: "vk_user_id=1&sign=bad" } }, r, next);
  expect(r.statusCode).toBe(403);
  expect(next).not.toHaveBeenCalled();
});

test("requireVkUser accepts valid VK launch params", () => {
  const r = res();
  const next = jest.fn();
  const req = { body: { params: "vk_user_id=42&sign=ok" }, query: {} };
  c.requireVkUser(req, r, next);
  expect(next).toHaveBeenCalled();
  expect(req.vkUserId).toBe("42");
});

test("list returns only unconsumed grants and sums pearls", async () => {
  prisma.vkGrant.findMany.mockResolvedValue([
    { id: "g1", orderId: "o1", pearls: 1000 },
    { id: "g2", orderId: "o2", pearls: 2000 },
  ]);
  const r = res();
  await c.list({ vkUserId: "42" }, r);
  expect(r.body).toEqual({ ok: true, pearls: 3000, orders: ["o1", "o2"] });
});

test("claim marks grants one by one and returns only actually claimed", async () => {
  prisma.vkGrant.findMany.mockResolvedValue([
    { id: "g1", pearls: 1000 },
    { id: "g2", pearls: 2000 },
  ]);
  const tx = { vkGrant: { updateMany: jest.fn() } };
  tx.vkGrant.updateMany
    .mockResolvedValueOnce({ count: 1 })
    .mockResolvedValueOnce({ count: 0 });
  prisma.$transaction.mockImplementation(async (fn) => fn(tx));

  const r = res();
  await c.claim({ vkUserId: "42" }, r);
  expect(r.body).toEqual({ ok: true, pearls: 1000, consumed: 1 });
  expect(tx.vkGrant.updateMany).toHaveBeenCalledTimes(2);
  expect(tx.vkGrant.updateMany.mock.calls[0][0].where).toMatchObject({ id: "g1", vkUserId: "42", consumed: false });
});

test("legacy migration is disabled unless explicitly enabled", async () => {
  prisma.vkGrant.findMany.mockResolvedValue([]);
  await c.list({ vkUserId: "42" }, res());
  expect(vkPayments.readGrants).not.toHaveBeenCalled();
});
