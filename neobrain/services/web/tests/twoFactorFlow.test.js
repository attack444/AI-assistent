// Интеграционный сценарий 2FA: setup → enable → login challenge → TOTP →
// recovery-код → disable. Требует тестовую БД/Redis (как api.test.js).
const { execSync } = require("child_process");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-secret-32-characters-minimum-len";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public";
process.env.REDIS_URL = process.env.TEST_REDIS_URL || "redis://127.0.0.1:6379/15";
process.env.LLM_GATEWAY_URL = "http://gateway.mock";

const request = require("supertest");
const prisma = require("../src/db");
const redis = require("../src/redis");
const app = require("../src/app");
const twoFactor = require("../src/utils/twoFactor");

const email = `2fa-${Date.now()}@test.local`;
const password = "password123";
let agent;
let csrfToken = "";

async function csrf() {
  // После входа /login редиректит, поэтому CSRF берём со страницы кабинета
  // (middleware ставит куку на любой GET, если её ещё нет).
  const res = await agent.get("/neobrain/dashboard");
  const cookie = (res.headers["set-cookie"] || []).find((c) => c.startsWith("csrf="));
  return cookie ? cookie.split(";")[0].split("=")[1] : "";
}

async function login() {
  return agent.post("/api/auth/login").set("X-CSRF-Token", csrfToken).send({ email, password });
}

beforeAll(() => {
  execSync("npx prisma migrate deploy --schema=../../prisma/schema.prisma", {
    cwd: path.join(__dirname, ".."),
    env: process.env,
    stdio: "ignore",
  });
  agent = request.agent(app);
});

afterAll(async () => {
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) await prisma.user.delete({ where: { id: user.id } });
  const keys = await redis.keys("2fa:*");
  if (keys.length) await redis.del(...keys);
  await prisma.$disconnect();
  await redis.quit();
});

test("2FA полный цикл: setup → enable → login по TOTP/recovery → disable", async () => {
  csrfToken = await csrf();
  const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrfToken).send({
    email, password, displayName: "2FA Тест", consent: true,
  });
  expect(reg.status).toBe(200);

  const regWithout2fa = await agent.post("/api/auth/webauthn/register/options").set("X-CSRF-Token", csrfToken).send({});
  expect(regWithout2fa.status).toBe(409);

  const badSetup = await agent.post("/api/auth/2fa/setup").set("X-CSRF-Token", csrfToken).send({ password: "wrong" });
  expect(badSetup.status).toBe(400);

  const setup = await agent.post("/api/auth/2fa/setup").set("X-CSRF-Token", csrfToken).send({ password });
  expect(setup.status).toBe(200);
  expect(setup.body.secret).toBeTruthy();
  expect(setup.body.otpauth).toContain("otpauth://totp/");

  // Ключи можно добавлять только после реального enable (не просто setup).
  const waBeforeEnable = await agent.post("/api/auth/webauthn/register/options").set("X-CSRF-Token", csrfToken).send({});
  expect(waBeforeEnable.status).toBe(409);

  const code = twoFactor.generateTotp(setup.body.secret);
  const badEnable = await agent.post("/api/auth/2fa/enable").set("X-CSRF-Token", csrfToken).send({ code: "000000" });
  expect(badEnable.status).toBe(400);

  const enable = await agent.post("/api/auth/2fa/enable").set("X-CSRF-Token", csrfToken).send({ code });
  expect(enable.status).toBe(200);
  expect(enable.body.recoveryCodes).toHaveLength(8);
  const recovery = enable.body.recoveryCodes[0];
  const recoveryForDisable = enable.body.recoveryCodes[1];

  const waOpts = await agent.post("/api/auth/webauthn/register/options").set("X-CSRF-Token", csrfToken).send({});
  expect(waOpts.status).toBe(200);
  expect(waOpts.body.options?.challenge).toBeTruthy();
  const waList = await agent.get("/api/auth/webauthn/credentials");
  expect(waList.status).toBe(200);
  expect(waList.body.credentials).toEqual([]);

  await agent.post("/api/auth/logout").set("X-CSRF-Token", csrfToken);
  
  const first = await login();
  expect(first.status).toBe(200);
  expect(first.body.twoFactorRequired).toBe(true);
  expect(first.body.challenge).toMatch(/^[a-f0-9]{32,}$/);
  expect(first.body.webauthn).toBeNull();

  const bad2fa = await agent.post("/api/auth/login/2fa").set("X-CSRF-Token", csrfToken)
    .send({ challenge: first.body.challenge, code: "000000" });
  expect(bad2fa.status).toBe(400);

  const good2fa = await agent.post("/api/auth/login/2fa").set("X-CSRF-Token", csrfToken)
    .send({ challenge: first.body.challenge, code: twoFactor.generateTotp(setup.body.secret, Date.now() + 30000) });
  expect(good2fa.status).toBe(200);
  expect(good2fa.body.user.email).toBe(email);

  const status = await agent.get("/api/auth/2fa/status");
  expect(status.body.enabled).toBe(true);
  expect(status.body.recoveryCodesLeft).toBe(8);

  await agent.post("/api/auth/logout").set("X-CSRF-Token", csrfToken);
  
  const second = await login();
  expect(second.body.twoFactorRequired).toBe(true);
  const recoveryLogin = await agent.post("/api/auth/login/2fa").set("X-CSRF-Token", csrfToken)
    .send({ challenge: second.body.challenge, code: recovery });
  expect(recoveryLogin.status).toBe(200);

  const status2 = await agent.get("/api/auth/2fa/status");
  expect(status2.body.recoveryCodesLeft).toBe(7);

  const disable = await agent.post("/api/auth/2fa/disable").set("X-CSRF-Token", csrfToken).send({
    password,
    code: recoveryForDisable,
  });
  expect(disable.status).toBe(200);

  await agent.post("/api/auth/logout").set("X-CSRF-Token", csrfToken);
  
  const finalLogin = await login();
  expect(finalLogin.status).toBe(200);
  expect(finalLogin.body.twoFactorRequired).toBeUndefined();
  expect(finalLogin.body.user.twoFactorEnabled).toBe(false);
});
