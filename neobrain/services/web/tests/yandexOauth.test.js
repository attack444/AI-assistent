jest.mock("../src/yandex-oauth", () => ({
  oauthConfigured: jest.fn(() => true),
  authUrl: jest.fn(() => "https://oauth.yandex.ru/authorize?x=1"),
  consumeState: jest.fn(),
  exchangeCode: jest.fn(),
  getProfile: jest.fn(),
}));
jest.mock("../src/db", () => ({ user: { findUnique: jest.fn(), update: jest.fn() }, $transaction: jest.fn() }));
jest.mock("../src/middleware/auth", () => ({ createSession: jest.fn() }));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn(() => Promise.resolve()) }));
jest.mock("../src/utils/referral", () => ({
  referralDataForCreate: jest.fn(async () => ({})),
  findReferrer: jest.fn(async () => null),
  REFERRAL_BONUS: 100,
}));
jest.mock("../src/utils/audit", () => ({ recordAsync: jest.fn() }));

const yandex = require("../src/yandex-oauth");
const prisma = require("../src/db");
const auth = require("../src/middleware/auth");
const c = require("../src/controllers/yandexOauthController");

function res() {
  return {
    statusCode: 200,
    body: null,
    redirectTo: null,
    cookies: [],
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    redirect(url) { this.redirectTo = url; return this; },
    clearCookie(name) { this.cookies.push(name); },
  };
}
const req = (query = {}, body = {}) => ({
  query, body, cookies: {}, secure: false, protocol: "https", get: () => "neobrain.site",
});

beforeEach(() => {
  jest.clearAllMocks();
  yandex.oauthConfigured.mockReturnValue(true);
  yandex.consumeState.mockResolvedValue("ok");
  yandex.exchangeCode.mockResolvedValue({ accessToken: "at" });
  yandex.getProfile.mockResolvedValue({ yandexId: "y1", name: "Yandex User", email: "y@example.com" });
  prisma.user.findUnique.mockResolvedValue({ id: "u1", yandexId: "y1", displayName: "Y", twoFactorEnabled: false });
  prisma.user.update.mockResolvedValue({});
  auth.createSession.mockResolvedValue();
});

test("authUrl checks configuration", async () => {
  let r = res();
  await c.authUrl({}, r);
  expect(r.body.url).toContain("oauth.yandex.ru");

  yandex.oauthConfigured.mockReturnValueOnce(false);
  r = res();
  await c.authUrl({}, r);
  expect(r.statusCode).toBe(400);
});

test("callback handles missing params/bad state and successful login", async () => {
  let r = res();
  await c.callback(req({ code: "c" }), r);
  expect(r.redirectTo).toContain("yandex=error");

  yandex.consumeState.mockResolvedValueOnce(false);
  r = res();
  await c.callback(req({ code: "c", state: "s" }), r);
  expect(r.redirectTo).toContain("yandex=error");

  r = res();
  await c.callback(req({ code: "c", state: "s" }), r);
  expect(auth.createSession).toHaveBeenCalled();
  expect(r.redirectTo).toContain("cabinet");
});

test("callback does not bypass 2FA and handles provider errors", async () => {
  prisma.user.findUnique.mockResolvedValueOnce({ id: "u1", displayName: "Y", twoFactorEnabled: true });
  let r = res();
  await c.callback(req({ code: "c", state: "s" }), r);
  expect(r.redirectTo).toContain("twofa=1");

  yandex.exchangeCode.mockRejectedValueOnce(new Error("provider"));
  r = res();
  await c.callback(req({ code: "c", state: "s" }), r);
  expect(r.redirectTo).toContain("yandex=error");
});

test("tokenLogin validates token, 2FA and success", async () => {
  let r = res();
  await c.tokenLogin(req({}, {}), r);
  expect(r.statusCode).toBe(400);

  yandex.oauthConfigured.mockReturnValueOnce(false);
  r = res();
  await c.tokenLogin(req({}, { access_token: "at" }), r);
  expect(r.statusCode).toBe(400);

  prisma.user.findUnique.mockResolvedValueOnce({ id: "u1", displayName: "Y", twoFactorEnabled: true });
  r = res();
  await c.tokenLogin(req({}, { access_token: "at" }), r);
  expect(r.statusCode).toBe(403);

  r = res();
  await c.tokenLogin(req({}, { access_token: "at" }), r);
  expect(r.body).toEqual({ ok: true });
});
