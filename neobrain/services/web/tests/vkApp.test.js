jest.mock("../src/vk-app", () => ({
  miniAppsConfigured: jest.fn(() => true),
  parseLaunchParams: jest.fn(() => ({ vk_user_id: "42", sign: "ok" })),
  verifyLaunchParams: jest.fn(() => true),
}));
jest.mock("../src/db", () => ({ user: { findUnique: jest.fn(), update: jest.fn() }, $transaction: jest.fn() }));
jest.mock("../src/middleware/auth", () => ({ createSession: jest.fn() }));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn(() => Promise.resolve()) }));
jest.mock("../src/utils/referral", () => ({
  referralDataForCreate: jest.fn(async () => ({})),
  findReferrer: jest.fn(async () => null),
  REFERRAL_BONUS: 100,
}));
jest.mock("../src/controllers/authController", () => ({ publicUser: jest.fn((u) => u) }));

const vkApp = require("../src/vk-app");
const prisma = require("../src/db");
const auth = require("../src/middleware/auth");
const c = require("../src/controllers/vkAppController");

function res() {
  return {
    statusCode: 200,
    body: null,
    rendered: null,
    locals: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    render(view, data) { this.rendered = { view, data }; return this; },
    removeHeader() {},
    clearCookie() {},
  };
}
const req = (body = {}, url = "/neobrain/vk-app") => ({
  body, originalUrl: url, user: null, cookies: {}, secure: false,
  protocol: "https", get: () => "neobrain.site",
});

beforeEach(() => {
  jest.clearAllMocks();
  vkApp.miniAppsConfigured.mockReturnValue(true);
  vkApp.parseLaunchParams.mockReturnValue({ vk_user_id: "42", sign: "ok" });
  vkApp.verifyLaunchParams.mockReturnValue(true);
  prisma.user.findUnique.mockResolvedValue({ id: "u1", vkId: "42", displayName: "VK", twoFactorEnabled: false });
  auth.createSession.mockResolvedValue();
});

test("page renders configured/unconfigured and verifies launch params", async () => {
  vkApp.miniAppsConfigured.mockReturnValueOnce(false);
  let r = res();
  await c.page(req(), r);
  expect(r.rendered.data.miniApp.configured).toBe(false);

  r = res();
  await c.page(req(), r);
  expect(auth.createSession).toHaveBeenCalled();

  vkApp.verifyLaunchParams.mockReturnValueOnce(false);
  r = res();
  await c.page(req(), r);
  expect(r.rendered.data.miniApp.error).toContain("подпись");
});

test("page does not bypass 2FA", async () => {
  prisma.user.findUnique.mockResolvedValueOnce({ id: "u1", vkId: "42", twoFactorEnabled: true });
  const r = res();
  await c.page(req(), r);
  expect(r.rendered.data.miniApp.error).toContain("2FA");
});

test("miniLogin validates config, signature, user id and 2FA", async () => {
  vkApp.miniAppsConfigured.mockReturnValueOnce(false);
  let r = res();
  await c.miniLogin(req({ params: "x" }), r);
  expect(r.statusCode).toBe(400);

  vkApp.verifyLaunchParams.mockReturnValueOnce(false);
  r = res();
  await c.miniLogin(req({ params: "x" }), r);
  expect(r.statusCode).toBe(400);

  vkApp.parseLaunchParams.mockReturnValueOnce({ vk_user_id: "" });
  r = res();
  await c.miniLogin(req({ params: "x" }), r);
  expect(r.statusCode).toBe(400);

  prisma.user.findUnique.mockResolvedValueOnce({ id: "u1", vkId: "42", twoFactorEnabled: true });
  r = res();
  await c.miniLogin(req({ params: "x" }), r);
  expect(r.statusCode).toBe(403);
});

test("miniLogin creates a session for a valid VK user", async () => {
  prisma.user.findUnique.mockResolvedValue({ id: "u1", vkId: "42", displayName: "VK", twoFactorEnabled: false });
  const r = res();
  await c.miniLogin(req({ params: "x" }), r);
  expect(auth.createSession).toHaveBeenCalled();
  expect(r.body.ok).toBe(true);
});
