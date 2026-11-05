jest.mock("@simplewebauthn/server", () => ({
  generateRegistrationOptions: jest.fn(async () => ({ challenge: "reg-challenge" })),
  generateAuthenticationOptions: jest.fn(async () => ({ challenge: "login-challenge" })),
  verifyRegistrationResponse: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
}));
jest.mock("../src/db", () => ({
  user: { findUnique: jest.fn() },
  webAuthnCredential: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
}));
jest.mock("../src/redis", () => ({ set: jest.fn(), get: jest.fn(), del: jest.fn() }));
jest.mock("../src/middleware/auth", () => ({ createSession: jest.fn() }));
jest.mock("../src/utils/audit", () => ({ recordAsync: jest.fn() }));

const webauthn = require("@simplewebauthn/server");
const prisma = require("../src/db");
const redis = require("../src/redis");
const auth = require("../src/middleware/auth");
const c = require("../src/controllers/webauthnController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}) => ({
  body, params, user: { id: "u1", email: "u@example.com" },
  hostname: "neobrain.site", protocol: "https", get: () => "neobrain.site",
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.user.findUnique.mockResolvedValue({ id: "u1", email: "u@example.com", displayName: "U", twoFactorEnabled: true });
  prisma.webAuthnCredential.findMany.mockResolvedValue([]);
  prisma.webAuthnCredential.create.mockResolvedValue({ id: "c1" });
  prisma.webAuthnCredential.update.mockResolvedValue({});
  prisma.webAuthnCredential.delete.mockResolvedValue({});
  redis.set.mockResolvedValue("OK");
  redis.get.mockResolvedValue(null);
  redis.del.mockResolvedValue(1);
});

test("context derives RP ID and origin", () => {
  expect(c.context(req())).toEqual({ rpID: "neobrain.site", origin: "https://neobrain.site" });
  expect(c.context({ ...req(), hostname: "localhost" }).rpID).toBe("localhost");
});

test("registerOptions requires 2FA then stores a challenge", async () => {
  prisma.user.findUnique.mockResolvedValueOnce({ id: "u1", twoFactorEnabled: false });
  let r = res();
  await c.registerOptions(req(), r);
  expect(r.statusCode).toBe(409);

  prisma.user.findUnique.mockResolvedValueOnce({ id: "u1", twoFactorEnabled: true, email: "u@example.com" });
  r = res();
  await c.registerOptions(req(), r);
  expect(r.body.options.challenge).toBe("reg-challenge");
  expect(redis.set).toHaveBeenCalledWith("webauthn:reg:u1", expect.any(String), "EX", 300);
});

test("registerVerify rejects missing challenge and stores a verified credential", async () => {
  let r = res();
  await c.registerVerify(req({ response: {} }), r);
  expect(r.statusCode).toBe(400);

  redis.get.mockResolvedValueOnce(JSON.stringify({ expectedChallenge: "reg-challenge" }));
  webauthn.verifyRegistrationResponse.mockResolvedValueOnce({
    verified: true,
    registrationInfo: { credential: { id: "cred1", publicKey: Buffer.from("pk"), counter: 1, transports: ["usb"] } },
  });
  r = res();
  await c.registerVerify(req({ response: { id: "x" }, deviceName: "Key" }), r);
  expect(prisma.webAuthnCredential.create).toHaveBeenCalled();
  expect(r.body).toEqual({ ok: true });
});

test("listCredentials and deleteCredential", async () => {
  prisma.webAuthnCredential.findMany.mockResolvedValueOnce([{ id: "c1", deviceName: "Key", transports: "usb", createdAt: new Date(), lastUsedAt: null }]);
  let r = res();
  await c.listCredentials(req(), r);
  expect(r.body.credentials[0]).toMatchObject({ id: "c1", deviceName: "Key", transports: ["usb"] });

  prisma.webAuthnCredential.findFirst.mockResolvedValueOnce({ id: "c1" });
  r = res();
  await c.deleteCredential(req({}, { id: "c1" }), r);
  expect(prisma.webAuthnCredential.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
});

test("loginVerify rejects missing challenge / response / credential", async () => {
  let r = res();
  await c.loginVerify(req({}), r);
  expect(r.statusCode).toBe(400);

  redis.get.mockResolvedValueOnce("u1").mockResolvedValueOnce(null);
  r = res();
  await c.loginVerify(req({ challenge: "ch" }), r);
  expect(r.statusCode).toBe(400);

  redis.get.mockResolvedValueOnce("u1").mockResolvedValueOnce(JSON.stringify({ expectedChallenge: "ch" }));
  r = res();
  await c.loginVerify(req({ challenge: "ch", response: null }), r);
  expect(r.statusCode).toBe(400);
});
