jest.mock("../src/db", () => ({
  gameUser: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  gameScore: { findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
  $transaction: jest.fn(),
}));
jest.mock("bcryptjs", () => ({ hash: jest.fn(async () => "hash"), compare: jest.fn(async () => true) }));
jest.mock("../src/middleware/authGame", () => ({ createSession: jest.fn(), destroySession: jest.fn() }));
jest.mock("../src/controllers/achievementsController", () => ({ checkAll: jest.fn(() => Promise.resolve()) }));
jest.mock("../src/controllers/gameWalletController", () => ({ creditCoins: jest.fn() }));
jest.mock("../src/utils/game-referral", () => ({
  REF_COOKIE: "nb_game_ref",
  BONUS_REFERRER: 100,
  BONUS_REFERRED: 50,
  generateUniqueCode: jest.fn(async () => "CODE"),
  findReferrer: jest.fn(async () => null),
}));
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/utils/audit", () => ({ recordAsync: jest.fn() }));
jest.mock("../src/controllers/leaderboardController", () => ({ GAME_SLUGS: ["ocean"] }));

const bcrypt = require("bcryptjs");
const prisma = require("../src/db");
const authGame = require("../src/middleware/authGame");
const referral = require("../src/utils/game-referral");
const c = require("../src/controllers/authGameController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    clearCookie() {},
  };
}
const req = (body = {}, cookies = {}) => ({ body, cookies, headers: {}, ip: "127.0.0.1", secure: false });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.gameUser.findFirst.mockResolvedValue(null);
  prisma.gameUser.create.mockResolvedValue({ id: "g1", email: "g@example.com", displayName: "G" });
  prisma.gameUser.update.mockResolvedValue({});
  authGame.createSession.mockResolvedValue();
  authGame.destroySession.mockResolvedValue();
  bcrypt.compare.mockResolvedValue(true);
  prisma.gameScore.findUnique.mockResolvedValue(null);
  prisma.gameScore.update.mockResolvedValue({});
  prisma.gameScore.delete.mockResolvedValue({});
});

test("register rejects duplicate email and creates a player", async () => {
  prisma.gameUser.findFirst.mockResolvedValueOnce({ id: "old" });
  let r = res();
  await c.register(req({ email: "g@example.com", password: "password123", consent: true }), r);
  expect(r.statusCode).toBe(409);

  r = res();
  await c.register(req({ email: "G@example.com", password: "password123", consent: true }), r);
  expect(r.body.ok).toBe(true);
  expect(prisma.gameUser.create.mock.calls[0][0].data.email).toBe("g@example.com");
  expect(authGame.createSession).toHaveBeenCalled();
});

test("register credits referral bonuses", async () => {
  referral.findReferrer.mockResolvedValueOnce({ id: "ref" });
  prisma.$transaction.mockImplementation(async (fn) => fn({
    gameUser: { update: jest.fn() },
  }));
  const r = res();
  await c.register(req({ email: "g@example.com", password: "password123", consent: true }, { nb_game_ref: "CODE" }), r);
  expect(prisma.$transaction).toHaveBeenCalled();
});

test("login rejects wrong credentials and accepts valid", async () => {
  prisma.gameUser.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.login(req({ email: "g@example.com", password: "bad" }), r);
  expect(r.statusCode).toBe(401);

  prisma.gameUser.findFirst.mockResolvedValueOnce({ id: "g1", email: "g@example.com", passwordHash: "hash" });
  r = res();
  await c.login(req({ email: "g@example.com", password: "good" }), r);
  expect(r.body.ok).toBe(true);
  expect(authGame.createSession).toHaveBeenCalled();
});

test("me/logout require a game user", async () => {
  let r = res();
  await c.me({ gameUser: null }, r);
  expect(r.statusCode).toBe(401);

  r = res();
  await c.me({ gameUser: { id: "g1", email: "g@example.com" } }, r);
  expect(r.body.user.id).toBe("g1");

  r = res();
  await c.logout({ gameUser: { id: "g1" } }, r);
  expect(authGame.destroySession).toHaveBeenCalled();
  expect(r.body.ok).toBe(true);
});


test("adoptAnonymous moves or merges anonymous scores", async () => {
  let r = res();
  await c.adoptAnonymous({ gameUser: null, body: { anonymousKey: "anon" } }, r);
  expect(r.statusCode).toBe(401);

  r = res();
  await c.adoptAnonymous({ gameUser: { id: "g1" }, body: { anonymousKey: "anon" } }, r);
  expect(r.body.moved).toBe(0);

  prisma.gameScore.findUnique
    .mockResolvedValueOnce({ id: "a1", score: 10, level: 1, playerName: "A" })
    .mockResolvedValueOnce(null);
  r = res();
  await c.adoptAnonymous({ gameUser: { id: "g1" }, body: { anonymousKey: "anon" } }, r);
  expect(prisma.gameScore.update).toHaveBeenCalled();
  expect(r.body.moved).toBe(1);
});