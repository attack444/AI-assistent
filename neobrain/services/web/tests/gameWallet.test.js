jest.mock("../src/db", () => ({
  gameWallet: { findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn(), updateMany: jest.fn() },
  gameWalletTransaction: { create: jest.fn(), findMany: jest.fn(), aggregate: jest.fn() },
  gameUser: { update: jest.fn() },
  gamePayment: { create: jest.fn() },
  gameGrant: { create: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
}));
jest.mock("../src/config", () => ({
  isRobokassaConfigured: jest.fn(() => true),
  robokassa: { resultUrl: "https://neobrain.site/api/payments/robokassa/result" },
}));
jest.mock("../src/robokassa", () => ({
  buildReceiptItem: jest.fn((x) => x),
  buildPaymentUrl: jest.fn(() => "https://pay.example/1"),
}));
jest.mock("../src/utils/audit", () => ({ recordAsync: jest.fn() }));
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/utils/game-referral", () => ({ generateUniqueCode: jest.fn(async () => "REFCODE") }));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn() }));
jest.mock("../src/controllers/achievementsController", () => ({
  checkExchangeAchievement: jest.fn(() => Promise.resolve()),
}));

const prisma = require("../src/db");
const config = require("../src/config");
const wallet = require("../src/controllers/gameWalletController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (gameUser = { id: "g1" }, body = {}) => ({
  gameUser, body, protocol: "https", get: () => "neobrain.site",
  user: gameUser, ip: "127.0.0.1", headers: {},
});

beforeEach(() => {
  jest.clearAllMocks();
  config.isRobokassaConfigured.mockReturnValue(true);
  prisma.gameWallet.findUnique.mockResolvedValue({ id: "w1", gameUserId: "g1", balanceCoins: 100 });
  prisma.gameWallet.create.mockResolvedValue({ id: "w1", balanceCoins: 0 });
  prisma.gameWalletTransaction.create.mockResolvedValue({ id: "t1" });
  prisma.gameWalletTransaction.findMany.mockResolvedValue([]);
  prisma.gamePayment.create.mockResolvedValue({ id: "p1" });
  prisma.$queryRaw.mockResolvedValue([{ v: 42 }]);
});

test("findPack returns known pack and null otherwise", () => {
  expect(wallet.findPack("coins_start")).toMatchObject({ coins: 100 });
  expect(wallet.findPack("nope")).toBeNull();
});

test("ensureWallet returns existing, creates missing, handles race", async () => {
  expect((await wallet.ensureWallet("g1")).id).toBe("w1");
  prisma.gameWallet.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "w2" });
  prisma.gameWallet.create.mockRejectedValueOnce(new Error("unique"));
  const w = await wallet.ensureWallet("g1");
  expect(w.id).toBe("w2");
});

test("creditCoins rejects non-positive amount and writes a transaction", async () => {
  await expect(wallet.creditCoins({}, "g1", 0, "bonus")).rejects.toThrow();
  const tx = {
    gameWallet: { upsert: jest.fn(async () => ({ id: "w1", balanceCoins: 150 })) },
    gameWalletTransaction: { create: jest.fn(async () => ({ id: "t1" })) },
  };
  const out = await wallet.creditCoins(tx, "g1", 50, "bonus");
  expect(out.transaction.id).toBe("t1");
  expect(tx.gameWalletTransaction.create.mock.calls[0][0].data.amountCoins).toBe(50);
});

test("debitCoins covers no wallet, not enough, race and success", async () => {
  const tx = { gameWallet: { findUnique: jest.fn(), updateMany: jest.fn() }, gameWalletTransaction: { create: jest.fn() } };
  tx.gameWallet.findUnique.mockResolvedValueOnce(null);
  expect(await wallet.debitCoins(tx, "g1", 10, "spend")).toMatchObject({ ok: false, reason: "no_wallet" });

  tx.gameWallet.findUnique.mockResolvedValueOnce({ id: "w1", balanceCoins: 5 });
  expect(await wallet.debitCoins(tx, "g1", 10, "spend")).toMatchObject({ ok: false, reason: "not_enough" });

  tx.gameWallet.findUnique.mockResolvedValueOnce({ id: "w1", balanceCoins: 100 });
  tx.gameWallet.updateMany.mockResolvedValueOnce({ count: 0 });
  expect(await wallet.debitCoins(tx, "g1", 10, "spend")).toMatchObject({ ok: false, reason: "race" });

  tx.gameWallet.findUnique.mockResolvedValueOnce({ id: "w1", balanceCoins: 100 }).mockResolvedValueOnce({ id: "w1", balanceCoins: 90 });
  tx.gameWallet.updateMany.mockResolvedValueOnce({ count: 1 });
  tx.gameWalletTransaction.create.mockResolvedValueOnce({ id: "t2" });
  const ok = await wallet.debitCoins(tx, "g1", 10, "spend");
  expect(ok.ok).toBe(true);
  expect(tx.gameWalletTransaction.create.mock.calls[0][0].data.amountCoins).toBe(-10);
});

test("getBalance requires login and returns packs/transactions", async () => {
  let r = res();
  await wallet.getBalance(req(null), r);
  expect(r.statusCode).toBe(401);

  r = res();
  await wallet.getBalance(req(), r);
  expect(r.body.balance).toBe(100);
  expect(r.body.packs.length).toBe(wallet.COIN_PACKS.length);
});

test("createCheckout validates auth, provider, pack and custom amount", async () => {
  let r = res();
  await wallet.createCheckout(req(null), r);
  expect(r.statusCode).toBe(401);

  config.isRobokassaConfigured.mockReturnValueOnce(false);
  r = res();
  await wallet.createCheckout(req(), r);
  expect(r.statusCode).toBe(503);

  r = res();
  await wallet.createCheckout(req(null, { packId: "nope" }), r);
  expect(r.statusCode).toBe(401);

  r = res();
  await wallet.createCheckout(req({ id: "g1" }, { packId: "nope" }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await wallet.createCheckout(req({ id: "g1" }, { customAmount: 10 }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await wallet.createCheckout(req({ id: "g1" }, { packId: "coins_plus" }), r);
  expect(r.body).toMatchObject({ ok: true, invId: 42, coins: 550 });
});

test("exchangeToPearls rejects invalid auth/amount and handles insufficient balance", async () => {
  let r = res();
  await wallet.exchangeToPearls(req(null, { coins: 10 }), r);
  expect(r.statusCode).toBe(401);

  r = res();
  await wallet.exchangeToPearls(req({ id: "g1" }, { coins: 1 }), r);
  expect(r.statusCode).toBe(400);

  prisma.$transaction.mockImplementation(async (fn) => {
    const tx = {
      gameWallet: {
        findUnique: jest.fn().mockResolvedValueOnce({ id: "w1", balanceCoins: 5 }),
        updateMany: jest.fn(),
      },
      gameWalletTransaction: { create: jest.fn() },
      gameGrant: { create: jest.fn() },
    };
    return fn(tx);
  });
  r = res();
  await wallet.exchangeToPearls(req({ id: "g1" }, { coins: 10 }), r);
  expect(r.statusCode).toBe(400);
});


test("getReferral returns 401, creates a missing code and sums bonuses", async () => {
  let r = res();
  await wallet.getReferral({ gameUser: null }, r);
  expect(r.statusCode).toBe(401);

  prisma.gameUser = { update: jest.fn(async () => ({ id: "g1", referralCode: "REFCODE", referralCount: 2 })) };
  prisma.gameWalletTransaction.aggregate.mockResolvedValue({ _sum: { amountCoins: 100 } });
  r = res();
  await wallet.getReferral(req({ id: "g1", referralCount: 2 }), r);
  expect(r.body).toMatchObject({ code: "REFCODE", count: 2, earnedCoins: 100 });
});