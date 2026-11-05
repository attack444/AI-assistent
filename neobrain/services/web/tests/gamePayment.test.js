jest.mock("../src/db", () => ({
  gamePayment: { create: jest.fn(), updateMany: jest.fn() },
  gameGrant: { findMany: jest.fn(), updateMany: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
}));
jest.mock("../src/config", () => ({
  isRobokassaConfigured: jest.fn(() => true),
  payments: { gameDonatePacks: [{ id: "donate_small", pearls: 1000, title: "Small", priceRub: 10 }] },
  robokassa: { resultUrl: "https://neobrain.site/result" },
}));
jest.mock("../src/robokassa", () => ({
  buildReceiptItem: jest.fn((x) => x),
  buildPaymentUrl: jest.fn(() => "https://pay.example/1"),
}));
jest.mock("../src/utils/audit", () => ({ record: jest.fn(), recordAsync: jest.fn() }));
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn(() => Promise.resolve()) }));
jest.mock("../src/controllers/gameWalletController", () => ({ fulfillWalletPurchase: jest.fn() }));

const prisma = require("../src/db");
const config = require("../src/config");
const wallet = require("../src/controllers/gameWalletController");
const c = require("../src/controllers/gamePaymentController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}) => ({ body, gameUser: { id: "g1" }, protocol: "https", get: () => "neobrain.site", headers: {} });

beforeEach(() => {
  jest.clearAllMocks();
  config.isRobokassaConfigured.mockReturnValue(true);
  prisma.$queryRaw.mockResolvedValue([{ v: 42 }]);
  prisma.gamePayment.create.mockResolvedValue({ id: "p1" });
  prisma.gameGrant.findMany.mockResolvedValue([{ id: "g1", pearls: 1000 }]);
  prisma.$transaction.mockImplementation(async (fn) => fn({
    gamePayment: { updateMany: jest.fn(async () => ({ count: 1 })) },
    gameGrant: { create: jest.fn(async () => ({ id: "g1" })) },
  }));
});

test("fulfillGamePayment ignores an already succeeded payment and routes coins to wallet", async () => {
  await c.fulfillGamePayment({ status: "succeeded" });
  expect(prisma.gamePayment.updateMany).not.toHaveBeenCalled();

  await c.fulfillGamePayment({ id: "p1", status: "pending", productType: "coins_plus", gameUserId: "g1" });
  expect(wallet.fulfillWalletPurchase).toHaveBeenCalled();
});

test("fulfillGamePayment grants pearls for a known pack and ignores unknown", async () => {
  await c.fulfillGamePayment({ id: "p1", status: "pending", productType: "donate_small", gameUserId: "g1", amountRub: 10, invId: 1 });
  expect(prisma.$transaction).toHaveBeenCalled();

  prisma.$transaction.mockClear();
  await c.fulfillGamePayment({ id: "p2", status: "pending", productType: "nope", gameUserId: "g1" });
  expect(prisma.$transaction).not.toHaveBeenCalled();
});

test("createCheckout handles disabled provider, unknown product and success", async () => {
  config.isRobokassaConfigured.mockReturnValueOnce(false);
  let r = res();
  await c.createCheckout(req({ productType: "donate_small" }), r);
  expect(r.statusCode).toBe(503);

  r = res();
  await c.createCheckout(req({ productType: "nope" }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await c.createCheckout(req({ productType: "donate_small" }), r);
  expect(r.body).toMatchObject({ ok: true, invId: 42 });
});

test("listGrants requires login and sums unconsumed grants", async () => {
  let r = res();
  await c.listGrants({ gameUser: null }, r);
  expect(r.statusCode).toBe(401);

  r = res();
  await c.listGrants(req(), r);
  expect(r.body.total).toBe(1000);
  expect(r.body.grants).toHaveLength(1);
});


test("consumeGrants validates ownership and consumes atomically", async () => {
  let r = res();
  await c.consumeGrants({ gameUser: null, body: {} }, r);
  expect(r.statusCode).toBe(401);

  r = res();
  await c.consumeGrants({ gameUser: { id: "g1" }, body: { ids: [] } }, r);
  expect(r.body.consumed).toBe(0);

  prisma.gameGrant.findMany.mockResolvedValueOnce([{ id: "gr1", pearls: 500 }]);
  prisma.$transaction.mockImplementation(async (fn) => fn({ gameGrant: { updateMany: jest.fn(async () => ({ count: 1 })) } }));
  r = res();
  await c.consumeGrants({ gameUser: { id: "g1" }, body: { ids: ["gr1"] } }, r);
  expect(r.body).toMatchObject({ consumed: 1, pearls: 500 });
});