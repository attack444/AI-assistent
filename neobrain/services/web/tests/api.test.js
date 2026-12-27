// =============================================================================
//  Интеграционные тесты web-API (Jest + Supertest).
//  Требуют запущенные Postgres (тестовая БД) и Redis. Обращения к llm-gateway
//  замоканы (global.fetch), поэтому сам gateway для тестов не нужен.
//
//  Запуск:  npm test   (в services/web)
//  Переменные: TEST_DATABASE_URL (по умолчанию neobrain_test), REDIS_URL.
// =============================================================================
const { execSync } = require("child_process");
const path = require("path");
const fs = require("fs");

// --- Окружение ДО импорта приложения ---------------------------------------
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-secret-32-characters-minimum-len";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://neobrain:neobrain@127.0.0.1:5432/neobrain_test?schema=public";
// Отдельная Redis-БД (индекс 15), чтобы тесты не трогали данные dev-приложения.
process.env.REDIS_URL = process.env.TEST_REDIS_URL || "redis://127.0.0.1:6379/15";
process.env.LLM_GATEWAY_URL = "http://gateway.mock"; // всё равно замокаем fetch
// Тестовые Telegram-креды: реальный запрос не уйдёт (fetch замокан),
// но модуль telegram.js должен реально попытаться дёрнуть Bot API.
process.env.TELEGRAM_BOT_TOKEN = "test-bot-token";
process.env.TELEGRAM_ADMIN_CHAT_ID = "12345";
// VK env: notify.js → vk.sendAdminAlert (не Telegram)
process.env.VK_COMMUNITY_TOKEN = "test-vk-token";
process.env.VK_ADMIN_USER_ID = "99999";

const bcrypt = require("bcryptjs");
const request = require("supertest");
const prisma = require("../src/db");
const redis = require("../src/redis");
const config = require("../src/config");
const gitUtils = require("../src/utils/git");
const app = require("../src/app");
const llm = require("../src/llm");

// Достаём CSRF-токен: делаем GET, читаем куку csrf из ответа.
async function getCsrf(agent) {
  const res = await agent.get("/neobrain/login");
  const cookies = res.headers["set-cookie"] || [];
  const csrf = cookies
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith("csrf="));
  return csrf ? csrf.split("=")[1] : "";
}

beforeAll(() => {
  // Применяем миграции к тестовой БД.
  execSync("npx prisma migrate deploy --schema=../../prisma/schema.prisma", {
    cwd: path.join(__dirname, ".."),
    env: process.env,
    stdio: "ignore",
  });
});

beforeEach(async () => {
  // Чистим таблицы в FK-безопасном порядке.
  await prisma.tokenLog.deleteMany();
  await prisma.session.deleteMany();
  await prisma.agentTask.deleteMany();
  await prisma.seoAuditReport.deleteMany();
  await prisma.project.deleteMany();
  await prisma.lead.deleteMany();
  await prisma.gameRelease.deleteMany();
  await prisma.game.deleteMany();
  await prisma.pageStatic.deleteMany();
  await prisma.supportTicket.deleteMany();
  await prisma.supportFaq.deleteMany();
  await prisma.aiCache.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.lessonProgress.deleteMany();
  await prisma.learnProfile.deleteMany();
  await prisma.lesson.deleteMany();
  await prisma.course.deleteMany();
  await prisma.user.deleteMany();
  // Чистим тестовую Redis-БД (кэш ответов, сессии, rate-limit) — только db 15.
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  await redis.quit();
});

async function makeAdmin() {
  return prisma.user.create({
    data: {
      email: "admin@test.local",
      passwordHash: await bcrypt.hash("password123", 10),
      role: "admin",
      balanceRub: 1000,
    },
  });
}

// --- Тесты ------------------------------------------------------------------
describe("Авторизация и SSO-сессия", () => {
  test("регистрация создаёт клиента и сессию", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({ email: "c@test.local", password: "password123", displayName: "C", consent: true });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe("client");

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("c@test.local");
  });

  test("без CSRF-токена изменяющий запрос отклоняется (403)", async () => {
    const agent = request.agent(app);
    await getCsrf(agent); // кука есть, но заголовок не пошлём
    const res = await agent
      .post("/api/auth/register")
      .send({ email: "x@test.local", password: "password123" , consent: true });
    expect(res.status).toBe(403);
  });

  test("невалидный email — 400 (zod)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({ email: "not-an-email", password: "password123" , consent: true });
    expect(res.status).toBe(400);
  });

  test("UTM-атрибуция из куки nb_utm пишется в аккаунт", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .set("Cookie", `csrf=${csrf}; nb_utm=${encodeURIComponent(JSON.stringify({ utmSource: "vk", utmMedium: "cpc", utmCampaign: "spring", firstReferrer: "vk.com" }))}`)
      .send({ email: "utm@test.local", password: "password123", displayName: "U", consent: true });
    expect(res.status).toBe(200);
    expect(res.body.user.utmSource).toBe("vk");
    expect(res.body.user.utmCampaign).toBe("spring");

    const dbUser = await prisma.user.findUnique({ where: { email: "utm@test.local" } });
    expect(dbUser.utmSource).toBe("vk");
    expect(dbUser.firstReferrer).toBe("vk.com");
  });
});

describe("Восстановление пароля (/api/auth/forgot-password, /reset-password)", () => {
  test("для существующего email создаёт токен и одинаковый ответ, как для несуществующего (нет утечки)", async () => {
    const agent = request.agent(app);
    // getCsrf() выдаёт куку csrf только один раз за агента (csrfIssue не
    // переиздаёт уже выставленную куку) — ниже переиспользуем один и тот же
    // csrf для всех запросов агента, а не зовём getCsrf() повторно.
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "forgot@test.local", password: "oldpassword1" , consent: true });

    const resExisting = await agent.post("/api/auth/forgot-password").set("X-CSRF-Token", csrf)
      .send({ email: "forgot@test.local" });
    const resMissing = await agent.post("/api/auth/forgot-password").set("X-CSRF-Token", csrf)
      .send({ email: "no-such-user@test.local" });

    expect(resExisting.status).toBe(200);
    expect(resMissing.status).toBe(200);
    expect(resExisting.body.message).toBe(resMissing.body.message); // не выдаём, есть ли email

    const tokens = await prisma.passwordResetToken.findMany();
    expect(tokens.length).toBe(1); // только для существующего пользователя
  });

  test("полный цикл: токен из ссылки восстановления меняет пароль, старый пароль перестаёт работать", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent); // одна кука csrf на весь агент, см. комментарий выше
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "reset@test.local", password: "oldpassword1" , consent: true });

    // Контроллер хранит только SHA256-хэш токена (см. authController.js) —
    // поэтому чтобы получить raw-токен, как из ссылки в письме, перехватываем
    // crypto.randomBytes на момент генерации (единственный источник токена).
    const crypto = require("crypto");
    const originalRandomBytes = crypto.randomBytes;
    let capturedRaw;
    jest.spyOn(crypto, "randomBytes").mockImplementationOnce((n) => {
      const buf = originalRandomBytes(n);
      capturedRaw = buf.toString("hex");
      return buf;
    });
    await agent.post("/api/auth/forgot-password").set("X-CSRF-Token", csrf).send({ email: "reset@test.local" });
    crypto.randomBytes.mockRestore();
    expect(capturedRaw).toBeTruthy();

    const resetRes = await agent.post("/api/auth/reset-password").set("X-CSRF-Token", csrf)
      .send({ token: capturedRaw, password: "newpassword2" });
    expect(resetRes.status).toBe(200);

    const loginOld = await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "reset@test.local", password: "oldpassword1" , consent: true });
    expect(loginOld.status).toBe(401);

    const loginNew = await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "reset@test.local", password: "newpassword2" , consent: true });
    expect(loginNew.status).toBe(200);
  });

  test("несуществующий/невалидный токен — 400", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent.post("/api/auth/reset-password").set("X-CSRF-Token", csrf)
      .send({ token: "0".repeat(64), password: "somepassword1" });
    expect(res.status).toBe(400);
  });

  test("повторное использование того же токена — 400", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "reuse@test.local", password: "oldpassword1" , consent: true });

    const crypto = require("crypto");
    const originalRandomBytes = crypto.randomBytes;
    let capturedRaw;
    jest.spyOn(crypto, "randomBytes").mockImplementationOnce((n) => {
      const buf = originalRandomBytes(n);
      capturedRaw = buf.toString("hex");
      return buf;
    });
    await agent.post("/api/auth/forgot-password").set("X-CSRF-Token", csrf).send({ email: "reuse@test.local" });
    crypto.randomBytes.mockRestore();

    const first = await agent.post("/api/auth/reset-password").set("X-CSRF-Token", csrf)
      .send({ token: capturedRaw, password: "newpassword2" });
    expect(first.status).toBe(200);

    const second = await agent.post("/api/auth/reset-password").set("X-CSRF-Token", csrf)
      .send({ token: capturedRaw, password: "anotherpassword3" });
    expect(second.status).toBe(400);
  });
});

describe("Смена пароля из кабинета (/api/auth/change-password)", () => {
  test("без входа — 401", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent.post("/api/auth/change-password").set("X-CSRF-Token", csrf)
      .send({ currentPassword: "a", newPassword: "somepassword1" });
    expect(res.status).toBe(401);
  });

  test("неверный текущий пароль — 400, пароль не меняется", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "changepw@test.local", password: "correctpass1" , consent: true });

    const res = await agent.post("/api/auth/change-password").set("X-CSRF-Token", csrf)
      .send({ currentPassword: "wrongpass", newPassword: "newpassword2" });
    expect(res.status).toBe(400);

    const login = await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "changepw@test.local", password: "correctpass1" , consent: true });
    expect(login.status).toBe(200);
  });

  test("верный текущий пароль — меняет пароль, старый перестаёт работать", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "changepw2@test.local", password: "correctpass1" , consent: true });

    const res = await agent.post("/api/auth/change-password").set("X-CSRF-Token", csrf)
      .send({ currentPassword: "correctpass1", newPassword: "brandnewpass2" });
    expect(res.status).toBe(200);

    const loginOld = await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "changepw2@test.local", password: "correctpass1" , consent: true });
    expect(loginOld.status).toBe(401);

    const loginNew = await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "changepw2@test.local", password: "brandnewpass2" , consent: true });
    expect(loginNew.status).toBe(200);
  });

  test("смена пароля отзывает сессии на других устройствах, текущая живёт", async () => {
    const deviceA = request.agent(app);
    const csrfA = await getCsrf(deviceA);
    await deviceA.post("/api/auth/register").set("X-CSRF-Token", csrfA)
      .send({ email: "changepw3@test.local", password: "correctpass1" , consent: true });

    // Второе "устройство" — отдельный агент со своей сессией.
    const deviceB = request.agent(app);
    const csrfB = await getCsrf(deviceB);
    await deviceB.post("/api/auth/login").set("X-CSRF-Token", csrfB)
      .send({ email: "changepw3@test.local", password: "correctpass1" , consent: true });
    expect((await deviceB.get("/api/auth/me")).status).toBe(200);

    const res = await deviceA.post("/api/auth/change-password").set("X-CSRF-Token", csrfA)
      .send({ currentPassword: "correctpass1", newPassword: "brandnewpass2" });
    expect(res.status).toBe(200);

    // Старая сессия второго устройства отозвана, текущее остаётся в системе.
    expect((await deviceB.get("/api/auth/me")).status).toBe(401);
    expect((await deviceA.get("/api/auth/me")).status).toBe(200);
  });
});

describe("Права доступа (RBAC)", () => {
  test("клиент НЕ имеет доступа к админ-биллингу (403)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "c2@test.local", password: "password123" , consent: true });
    const res = await agent.get("/api/admin/billing");
    expect(res.status).toBe(403);
  });

  test("админ имеет доступ к биллингу (200)", async () => {
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });
    const res = await agent.get("/api/admin/billing");
    expect(res.status).toBe(200);
    expect(res.body.totals).toBeDefined();
  });
});

describe("AI-агент (gateway замокан)", () => {
  beforeEach(() => {
    // Мокаем обращения web → llm-gateway.
    jest.spyOn(global, "fetch").mockImplementation(async (url, opts) => {
      if (String(url).endsWith("/quote")) {
        const input = JSON.parse(opts?.body || "{}").inputText || "";
        const cost = 0.01 + String(input).length / 100000;
        return { ok: true, status: 200, json: async () => ({ model: "mock", promptTokens: Math.ceil(input.length / 4), costRub: cost, maxCostRub: cost * 4 }) };
      }
      if (String(url).endsWith("/complete")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, model: "mock", tier: "cheap", text: "ответ", promptTokens: 10, outputTokens: 5, costRub: 0.02 }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test("quote → 202 durable: hold зарезервирован, синхронного списания нет", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "agent@test.local", password: "password123" , consent: true });
    await prisma.user.update({ where: { email: "agent@test.local" }, data: { balanceRub: 10, freeAttemptsLeft: 0 } });

    const quote = await agent.post("/api/agent/quote").set("X-CSRF-Token", csrf)
      .send({ instruction: "почини баг", diffText: "- a\n+ b" });
    expect(quote.status).toBe(200);
    expect(quote.body.costRub).toBeGreaterThan(0);

    const before = (await prisma.user.findUnique({ where: { email: "agent@test.local" } })).balanceRub;
    const run = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf)
      .send({ instruction: "почини баг", diffText: "- a\n+ b", clientRequestId: require("crypto").randomUUID() });
    expect(run.status).toBe(202);
    expect(run.body.taskId).toBeTruthy();
    expect(run.headers.deprecation).toBe("true");

    const task = await prisma.agentTask.findUnique({ where: { id: run.body.taskId } });
    expect(task.status).toBe("queued");
    expect(task.diffText).toBe("- a\n+ b");
    const user = await prisma.user.findUnique({ where: { email: "agent@test.local" } });
    expect(Number(user.reservedRub)).toBeGreaterThan(0);
    expect(Number(user.balanceRub)).toBe(Number(before)); // ещё не списано

    await agent.post(`/api/agent/tasks/${task.id}/cancel`).set("X-CSRF-Token", csrf).send({});
  });

  test("тариф хостинга без баланса не включает платный режим", async () => {
    const u = await prisma.user.create({
      data: { email: "poor@test.local", passwordHash: await bcrypt.hash("password123", 10), role: "client", balanceRub: 0, freeAttemptsLeft: 0 },
    });
    await prisma.subscription.create({
      data: { userId: u.id, plan: "starter", status: "active", startedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86400000) },
    });
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "poor@test.local", password: "password123", consent: true });
    const run = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf)
      .send({ instruction: "почини баг", diffText: "y" });
    expect(run.status).toBe(402); // без баланса ИИ недоступен
  });

  test("repoDir от клиента игнорируется — в задачу не попадает произвольный путь", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "repodir@test.local", password: "password123" , consent: true });

    const run = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf)
      .send({ instruction: "покажи diff", repoDir: path.join(__dirname, "..", "..", "..", "..") });
    expect(run.status).toBe(202);

    const task = await prisma.agentTask.findUnique({ where: { id: run.body.taskId } });
    expect(task.projectId).toBeNull();
    expect(task.instruction).toBe("покажи diff");
    expect(task.diffText).toBeNull();
    await agent.post(`/api/agent/tasks/${task.id}/cancel`).set("X-CSRF-Token", csrf).send({});
  });

  test("quote учитывает размер контекста проекта и отдаёт maxCostRub", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "ctxquote@test.local", password: "password123", consent: true });
    const project = await prisma.project.create({ data: { ownerId: reg.body.user.id, name: "Context Test" } });
    const dir = path.join(config.sitesRoot, project.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), "<html>" + "x".repeat(20000) + "</html>");

    try {
      const withoutCtx = await agent.post("/api/agent/quote").set("X-CSRF-Token", csrf)
        .send({ instruction: "Измени заголовок" });
      const withCtx = await agent.post("/api/agent/quote").set("X-CSRF-Token", csrf)
        .send({ instruction: "Измени заголовок", projectId: project.id });
      expect(withoutCtx.status).toBe(200);
      expect(withCtx.status).toBe(200);
      expect(withCtx.body.contextChars).toBeGreaterThan(3000);
      expect(withCtx.body.contextChars).toBeLessThanOrEqual(12000);
      expect(withCtx.body.promptTokens).toBeGreaterThan(withoutCtx.body.promptTokens);
      expect(withCtx.body.maxCostRub).toBeGreaterThan(withCtx.body.costRub);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("llm.complete с taskId пишет debit в billing ledger", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "ledger-debit@test.local", password: "password123", consent: true });
    const userId = reg.body.user.id;
    await prisma.user.update({ where: { id: userId }, data: { balanceRub: 10, freeAttemptsLeft: 0 } });
    const task = await prisma.agentTask.create({
      data: { userId, taskType: "agent", instruction: "ledger debit" },
    });

    const result = await llm.complete({
      taskType: "agent",
      messages: [{ role: "user", content: "ledger" }],
      userId,
      taskId: task.id,
      forceModel: "mock",
      charge: true,
      hold: false,
    });
    expect(result.text).toBe("ответ");

    const debit = await prisma.billingEntry.findFirst({ where: { taskId: task.id, kind: "debit" } });
    expect(debit).toBeTruthy();
    expect(Number(debit.amountRub)).toBe(0.02);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    expect(Number(user.balanceRub)).toBe(9.98);
  });
});

// Фронтенд-кнопка «✕» в истории агента: DELETE /api/agent/tasks/:id.
describe("История агента: удаление задачи", () => {
  test("удаляет только свою задачу и требует CSRF", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "delete-task@test.local", password: "password123", consent: true });
    const me = await agent.get("/api/auth/me");
    const task = await prisma.agentTask.create({
      data: {
        userId: me.body.user.id,
        instruction: "удалить меня",
        result: "",
        model: "mock",
        costRub: 0,
      },
    });

    const noCsrf = await agent.delete(`/api/agent/tasks/${task.id}`);
    expect(noCsrf.status).toBe(403);

    const del = await agent.delete(`/api/agent/tasks/${task.id}`)
      .set("X-CSRF-Token", csrf);
    expect(del.status).toBe(200);
    expect(await prisma.agentTask.findUnique({ where: { id: task.id } })).toBeNull();
  });
});

describe("Проекты: без лимита числа", () => {
  test("free-пользователь создаёт несколько проектов", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "many-projects@test.local", password: "password123", consent: true });
    for (let i = 0; i < 3; i++) {
      const r = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
        .send({ name: "Проект " + i, type: "static" });
      expect(r.status).toBe(200);
      expect(r.body.project.id).toBeTruthy();
    }
  });
});

describe("CMS студии", () => {
  test("админ создаёт игру, она появляется в списке", async () => {
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });

    const create = await agent.post("/api/admin/games").set("X-CSRF-Token", csrf)
      .send({ slug: "test-game", title: "Test Game", status: "dev" });
    expect(create.status).toBe(200);

    const list = await agent.get("/api/admin/games");
    expect(list.body.games.some((g) => g.slug === "test-game")).toBe(true);
  });
});

describe("Заявки с лендинга услуг", () => {
  test("публичная заявка сохраняется и видна админу", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const create = await agent.post("/api/leads").set("X-CSRF-Token", csrf).send({
      name: "Иван",
      contact: "ivan@example.com",
      service: "seo-audit",
      message: "Хочу аудит сайта",
      consent: true,
      consent: true,
    });
    expect(create.status).toBe(201);
    expect(create.body.id).toBeDefined();

    await makeAdmin();
    const adminAgent = request.agent(app);
    const adminCsrf = await getCsrf(adminAgent);
    await adminAgent.post("/api/auth/login").set("X-CSRF-Token", adminCsrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });
    const list = await adminAgent.get("/api/admin/leads");
    expect(list.status).toBe(200);
    expect(list.body.leads.some((l) => l.contact === "ivan@example.com")).toBe(true);
  });

  test("honeypot-поле website тихо игнорирует заявку", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const create = await agent.post("/api/leads").set("X-CSRF-Token", csrf).send({
      name: "Бот",
      contact: "bot@example.com",
      website: "http://spam.example",
      consent: true,
      consent: true,
    });
    expect(create.status).toBe(201);

    await makeAdmin();
    const adminAgent = request.agent(app);
    const adminCsrf = await getCsrf(adminAgent);
    await adminAgent.post("/api/auth/login").set("X-CSRF-Token", adminCsrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });
    const list = await adminAgent.get("/api/admin/leads");
    expect(list.body.leads.some((l) => l.contact === "bot@example.com")).toBe(false);
  });

  test("клиент не имеет доступа к списку заявок (403)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "c3@test.local", password: "password123" , consent: true });
    const res = await agent.get("/api/admin/leads");
    expect(res.status).toBe(403);
  });
});

describe("ИИ-техподдержка (/api/support/ask)", () => {
  beforeEach(() => {
    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith("/complete")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, model: "mock", tier: "cheap", text: "Спасибо за вопрос! Вот ответ поддержки.", promptTokens: 10, outputTokens: 5, costRub: 0.01 }) };
      }
      if (u.includes("api.vk.com")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test("гость может спросить поддержку без входа, тикет = resolved", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent.post("/api/support/ask").set("X-CSRF-Token", csrf)
      .send({ message: "Как подключить свой домен к проекту?" });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("resolved");
    expect(res.body.response).toContain("ответ поддержки");

    const ticket = await prisma.supportTicket.findUnique({ where: { id: res.body.ticketId } });
    expect(ticket).toBeTruthy();
    expect(ticket.status).toBe("resolved");
    expect(ticket.userId).toBeNull();
  });

  test("вопрос про оплату эскалируется (pending_admin) и шлёт Telegram-алерт", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent.post("/api/support/ask").set("X-CSRF-Token", csrf)
      .send({ message: "У меня списали деньги, но подписка не активировалась, помогите с оплатой" });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("pending_admin");

    const ticket = await prisma.supportTicket.findUnique({ where: { id: res.body.ticketId } });
    expect(ticket.status).toBe("pending_admin");

    // Проверяем, что был вызван fetch на Telegram Bot API (алерт админу).
    const vkCalls = global.fetch.mock.calls.filter(([u]) => String(u).includes("api.vk.com"));
    expect(vkCalls.length).toBeGreaterThan(0);
  });

  test("слишком короткое сообщение — 400 (zod)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent.post("/api/support/ask").set("X-CSRF-Token", csrf).send({ message: "ой" });
    expect(res.status).toBe(400);
  });

  test("админ видит тикеты и может управлять FAQ", async () => {
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });

    const create = await agent.post("/api/admin/support/faq").set("X-CSRF-Token", csrf)
      .send({ question: "Как оплатить подписку?", answer: "Напишите на почту, оплата пока ручная." });
    expect(create.status).toBe(200);

    const faqList = await agent.get("/api/admin/support/faq");
    expect(faqList.body.faq.some((f) => f.question.includes("оплатить"))).toBe(true);

    await agent.post("/api/support/ask").set("X-CSRF-Token", csrf).send({ message: "Расскажи про проекты" });
    const tickets = await agent.get("/api/admin/support/tickets");
    expect(tickets.status).toBe(200);
    expect(tickets.body.tickets.length).toBeGreaterThan(0);
  });

  test("клиент без роли admin не имеет доступа к тикетам (403)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "supportclient@test.local", password: "password123" , consent: true });
    const res = await agent.get("/api/admin/support/tickets");
    expect(res.status).toBe(403);
  });
});

describe("ai_cache: дедуп одинаковых промптов перед вызовом платного API", () => {
  beforeEach(async () => {
    await prisma.aiCache.deleteMany();
    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith("/complete")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, model: "mock", tier: "cheap", text: "Кэшируемый ответ поддержки.", promptTokens: 10, outputTokens: 5, costRub: 0.01 }) };
      }
      if (u.includes("api.vk.com")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test("второй одинаковый (даже с другими пробелами) вопрос НЕ бьёт по /complete — отдаётся из ai_cache", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);

    const first = await agent.post("/api/support/ask").set("X-CSRF-Token", csrf)
      .send({ message: "Как подключить свой домен к проекту?" });
    expect(first.status).toBe(200);
    expect(first.body.response).toBe("Кэшируемый ответ поддержки.");

    const completeCallsAfterFirst = global.fetch.mock.calls.filter(([u]) => String(u).endsWith("/complete")).length;
    expect(completeCallsAfterFirst).toBe(1);

    // Тот же смысл, но с лишними пробелами/переносами — нормализация должна схлопнуть в тот же MD5.
    const second = await agent.post("/api/support/ask").set("X-CSRF-Token", csrf)
      .send({ message: "  Как   подключить\nсвой домен к проекту?  " });
    expect(second.status).toBe(200);
    expect(second.body.response).toBe("Кэшируемый ответ поддержки.");

    const completeCallsAfterSecond = global.fetch.mock.calls.filter(([u]) => String(u).endsWith("/complete")).length;
    expect(completeCallsAfterSecond).toBe(1); // не вырос — второй раз в /complete не ходили

    const cached = await prisma.aiCache.findFirst();
    expect(cached).toBeTruthy();
    expect(cached.response).toBe("Кэшируемый ответ поддержки.");
  });

  test("хэш детерминирован и учитывает нормализацию пробелов (llm.promptHash)", () => {
    const llm = require("../src/llm");
    const a = llm.promptHash("support", [{ role: "user", content: "Привет   мир" }]);
    const b = llm.promptHash("support", [{ role: "user", content: "  Привет мир  " }]);
    const c = llm.promptHash("support", [{ role: "user", content: "Другой текст" }]);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("Генератор анонса обновления игры (/api/admin/releases/announcement)", () => {
  beforeEach(() => {
    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      if (String(url).endsWith("/complete")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, model: "mock", tier: "cheap", text: "🎮 Новое обновление уже здесь!", promptTokens: 20, outputTokens: 10, costRub: 0.02 }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test("админ получает сгенерированный анонс из тезисов", async () => {
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });
    await agent.post("/api/admin/games").set("X-CSRF-Token", csrf)
      .send({ slug: "test-game", title: "Test Game", status: "dev" });

    const res = await agent.post("/api/admin/releases/announcement").set("X-CSRF-Token", csrf)
      .send({ gameSlug: "test-game", bullets: "- добавили уровень 5\n- починили баг с прыжком" });
    expect(res.status).toBe(200);
    expect(res.body.text).toContain("обновление");
  });

  test("клиент не имеет доступа к генератору анонсов (403)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "announceclient@test.local", password: "password123" , consent: true });
    const res = await agent.post("/api/admin/releases/announcement").set("X-CSRF-Token", csrf)
      .send({ gameSlug: "test-game", bullets: "что-то поменялось" });
    expect(res.status).toBe(403);
  });

  test("возвращает site-текст + Telegram-пост + видео-сценарий одним вызовом (для игры)", async () => {
    global.fetch.mockImplementation(async (url) => {
      if (String(url).endsWith("/complete")) {
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true, model: "mock", tier: "cheap", promptTokens: 20, outputTokens: 40, costRub: 0.02,
            text:
              "===SITE===\n🎮 Новый уровень уже здесь!\n\n" +
              "===TELEGRAM===\n🔥 Обновление! #игры #5mb2\n\n" +
              "===VIDEO===\n0-6с: логотип — голос: \"Привет!\"\n6-12с: геймплей — голос: \"Новый уровень\"",
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });
    await agent.post("/api/admin/games").set("X-CSRF-Token", csrf)
      .send({ slug: "test-game-2", title: "Test Game 2", status: "dev" });

    const res = await agent.post("/api/admin/releases/announcement").set("X-CSRF-Token", csrf)
      .send({ gameSlug: "test-game-2", bullets: "- добавили уровень 5" });
    expect(res.status).toBe(200);
    expect(res.body.siteText).toContain("Новый уровень");
    expect(res.body.text).toBe(res.body.siteText); // обратная совместимость
    expect(res.body.telegramPost).toContain("#5mb2");
    expect(res.body.videoScript).toContain("0-6с");
    expect(res.body.videoScript).toContain("голос:");
  });

  test("работает и БЕЗ gameSlug — для новостей платформы/Studio IDE (topic вместо игры)", async () => {
    global.fetch.mockImplementation(async (url, opts) => {
      if (String(url).endsWith("/complete")) {
        const body = JSON.parse(opts.body);
        // Убеждаемся, что тема ушла в промпт моделью корректно.
        expect(body.messages.some((m) => m.content.includes("Neobrain Studio IDE"))).toBe(true);
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true, model: "mock", tier: "cheap", promptTokens: 20, outputTokens: 40, costRub: 0.02,
            text: "===SITE===\nНовый редактор кода\n\n===TELEGRAM===\n#neobrain #ide\n\n===VIDEO===\n0-6с: экран редактора — голос: \"Смотри\"",
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });

    const res = await agent.post("/api/admin/releases/announcement").set("X-CSRF-Token", csrf)
      .send({ topic: "Neobrain Studio IDE", bullets: "- добавили Monaco-редактор" });
    expect(res.status).toBe(200);
    expect(res.body.siteText).toContain("редактор");
    expect(res.body.telegramPost).toContain("#neobrain");
    expect(res.body.videoScript).toContain("экран редактора");
  });

  test("если модель не соблюла формат меток — деградирует честно (весь текст в siteText, остальное пусто)", async () => {
    global.fetch.mockImplementation(async (url) => {
      if (String(url).endsWith("/complete")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, model: "mock", tier: "cheap", text: "просто текст без меток формата", promptTokens: 5, outputTokens: 5, costRub: 0.001 }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
    await makeAdmin();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf)
      .send({ email: "admin@test.local", password: "password123" , consent: true });

    const res = await agent.post("/api/admin/releases/announcement").set("X-CSRF-Token", csrf)
      .send({ topic: "Что-то новое", bullets: "тезис" });
    expect(res.status).toBe(200);
    expect(res.body.siteText).toBe("просто текст без меток формата");
    expect(res.body.telegramPost).toBe("");
    expect(res.body.videoScript).toBe("");
  });
});

describe("Трёхуровневый лимит ИИ-чата (/api/agent/run)", () => {
  let fetchCalls;
  beforeEach(() => {
    fetchCalls = [];
    jest.spyOn(global, "fetch").mockImplementation(async (url, opts) => {
      const u = String(url);
      if (u.endsWith("/quote")) {
        return { ok: true, status: 200, json: async () => ({ model: "mock", promptTokens: 10, costRub: 0.05, maxCostRub: 0.1 }) };
      }
      if (u.endsWith("/complete")) {
        fetchCalls.push(JSON.parse(opts.body));
        return { ok: true, status: 200, json: async () => ({ ok: true, model: "mock", tier: "cheap", text: "ответ агента", promptTokens: 10, outputTokens: 5, costRub: 0.05 }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test("гость: 3 запроса проходят, 4-й — 429 quota_exceeded, дальше не бьёт по /complete", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    for (let i = 0; i < 3; i++) {
      const res = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf)
        .send({ instruction: `задача ${i}` });
      expect(res.status).toBe(200);
    }
    const blocked = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf)
      .send({ instruction: "4-я задача" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("quota_exceeded");
    expect(blocked.body.upgradeUrl).toBe("/neobrain/plans");
    expect(fetchCalls.length).toBe(3); // 4-й запрос не должен был дойти до gateway

    // Гостю принудительно подставляется бесплатная модель (FREE_TIER_MODEL —
    // DeepSeek, локальная Ollama убрана из каталога gateway).
    expect(fetchCalls[0].forceModel).toBe("deepseek-chat");
  });

  test("гостя считаем по IP: другой agent (те же куки-сессии, но тот же IP в supertest) видит тот же счётчик", async () => {
    const agent1 = request.agent(app);
    const csrf1 = await getCsrf(agent1);
    for (let i = 0; i < 3; i++) {
      await agent1.post("/api/agent/run").set("X-CSRF-Token", csrf1).send({ instruction: `x${i}` });
    }
    // Второй "гость" (новый cookie-jar), но supertest бьёт с того же локального IP —
    // лимит по IP должен уже быть исчерпан.
    const agent2 = request.agent(app);
    const csrf2 = await getCsrf(agent2);
    const res = await agent2.post("/api/agent/run").set("X-CSRF-Token", csrf2).send({ instruction: "y" });
    expect(res.status).toBe(429);
  });

  test("зарегистрирован без баланса: ИИ недоступен (402), дневных квот нет", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const regFree = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "freechat@test.local", password: "password123" , consent: true });
    await prisma.user.update({ where: { id: regFree.body.user.id }, data: { balanceRub: 0, freeAttemptsLeft: 0 } });
    const res = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf).send({ instruction: "задача" });
    expect(res.status).toBe(402);
    expect(res.body.error).toContain("баланс");
    expect(fetchCalls.length).toBe(0); // до модели не дошли
  });

  test("платный тариф: количество запросов не ограничено (>5 подряд проходят)", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "paidchat@test.local", password: "password123" , consent: true });
    const userId = reg.body.user.id;
    await prisma.user.update({ where: { id: userId }, data: { balanceRub: 1000 } });

    const ids = new Set();
    for (let i = 0; i < 7; i++) {
      const res = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf).send({ instruction: `задача ${i}` });
      expect(res.status).toBe(202);
      ids.add(res.body.taskId);
    }
    expect(ids.size).toBe(7);
    // Web больше не ходит в модель на /run — это делает agent_worker.
    expect(fetchCalls.length).toBe(0);
    const tasks = await prisma.agentTask.findMany({ where: { userId } });
    expect(tasks.length).toBe(7);
    expect(tasks.every((t) => t.status === "queued")).toBe(true);
  });

  test("тариф хостинга без баланса не включает ИИ: план starter, баланс 0 → 402", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "hostingnoquota@test.local", password: "password123", consent: true });
    const userId = reg.body.user.id;
    await prisma.user.update({ where: { id: userId }, data: { balanceRub: 0, freeAttemptsLeft: 0 } });
    await prisma.subscription.create({
      data: { userId, plan: "starter", status: "active", startedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86400000) },
    });
    const res = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf).send({ instruction: "задача" });
    expect(res.status).toBe(402);
    expect(fetchCalls.length).toBe(0);
  });

  test("/api/agent/quote бесплатен и не считается в дневной лимит гостя", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    for (let i = 0; i < 5; i++) {
      const res = await agent.post("/api/agent/quote").set("X-CSRF-Token", csrf).send({ instruction: "x" });
      expect(res.status).toBe(200);
    }
    // Все 3 демо-запроса на run всё ещё доступны — quote их не тратил.
    for (let i = 0; i < 3; i++) {
      const res = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf).send({ instruction: `задача номер ${i}` });
      expect(res.status).toBe(200);
    }
  });
});

describe("Личная история расходов (/api/reports/me)", () => {
  test("клиент видит только свои TokenLog", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "reporter@test.local", password: "password123" , consent: true });
    const userId = reg.body.user.id;

    await prisma.tokenLog.create({
      data: { userId, taskType: "agent", model: "mock", costRub: 1.23 },
    });
    await prisma.tokenLog.create({
      data: { userId: null, taskType: "agent", model: "mock", costRub: 99 },
    });

    const res = await agent.get("/api/reports/me");
    expect(res.status).toBe(200);
    expect(res.body.totals.tasks).toBe(1);
    expect(res.body.logs[0].costRub).toBeCloseTo(1.23);
  });

  test("GET /api/reports/me/billing — только свои движения ledger", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "ledger-me@test.local", password: "password123", consent: true });
    const userId = reg.body.user.id;
    const other = await prisma.user.create({
      data: { email: "ledger-other@test.local", passwordHash: await bcrypt.hash("password123", 10), role: "client" },
    });
    await prisma.billingEntry.create({
      data: { userId, kind: "topup", amountRub: 100, idempotencyKey: "topup:test:me" },
    });
    await prisma.billingEntry.create({
      data: { userId: other.id, kind: "topup", amountRub: 999, idempotencyKey: "topup:test:other" },
    });
    const res = await agent.get("/api/reports/me/billing");
    expect(res.status).toBe(200);
    expect(res.body.entries).toHaveLength(1);
    expect(res.body.entries[0].kind).toBe("topup");
    expect(res.body.entries[0].amountRub).toBe(100);
  });

  test("без входа — 401", async () => {
    const res = await request(app).get("/api/reports/me");
    expect(res.status).toBe(401);
  });
});

describe("Оплата Robokassa", () => {
  test("/api/payments/status — публичные цены", async () => {
    const res = await request(app).get("/api/payments/status");
    expect(res.status).toBe(200);
    expect(res.body.plans.starter).toBe(490);
    expect(res.body.assetSourcePriceRub).toBeGreaterThan(0);
    expect(Array.isArray(res.body.educationAmountsRub)).toBe(true);
  });

  test("/api/payments/checkout без ключей — 503", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "pay@test.local", password: "password123" , consent: true });
    const res = await agent.post("/api/payments/checkout").set("X-CSRF-Token", csrf)
      .send({ product: "subscription_starter" });
    expect(res.status).toBe(503);
  });
});

describe("Robokassa Result URL", () => {
  const config = require("../src/config");
  const robokassa = require("../src/robokassa");

  beforeEach(() => {
    config.robokassa.merchantLogin = "shop";
    config.robokassa.password1 = "pass1";
    config.robokassa.password2 = "pass2";
    // Алерты админу (Telegram/VK) не должны уходить в сеть из тестов.
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true, status: 200, json: async () => ({ ok: true }),
    });
  });
  afterEach(() => {
    config.robokassa.merchantLogin = "";
    config.robokassa.password1 = "";
    config.robokassa.password2 = "";
    jest.restoreAllMocks();
  });

  async function seedPendingPayment(invId, amountRub) {
    const user = await prisma.user.create({
      data: { email: `rk${invId}@test.local`, passwordHash: await bcrypt.hash("password123", 10), role: "client" },
    });
    const sub = await prisma.subscription.create({
      data: { userId: user.id, plan: "free", status: "inactive" },
    });
    const payment = await prisma.payment.create({
      data: {
        subscriptionId: sub.id,
        provider: "robokassa",
        invId,
        providerPaymentId: String(invId),
        productType: "subscription",
        productMeta: { plan: "starter", productKey: "subscription_starter" },
        amountRub,
        status: "pending",
      },
    });
    return { user, sub, payment };
  }

  test("сумма в callback не совпадает со счётом — 400, платёж не подтверждается", async () => {
    const { payment } = await seedPendingPayment(910001, 490);
    const outSum = "1.00"; // подпись валидная, но сумма занижена
    const sig = robokassa.resultSignature({ outSum, invId: "910001", shp: {} });
    const res = await request(app).post("/api/payments/robokassa/result").type("form")
      .send({ OutSum: outSum, InvId: "910001", SignatureValue: sig });
    expect(res.status).toBe(400);

    const fresh = await prisma.payment.findUnique({ where: { id: payment.id } });
    expect(fresh.status).toBe("pending");
  });

  test("корректная сумма и подпись — OK, платёж подтверждён и подписка активна", async () => {
    const { user, payment } = await seedPendingPayment(910002, 490);
    const outSum = "490.00";
    const sig = robokassa.resultSignature({ outSum, invId: "910002", shp: {} });
    const res = await request(app).post("/api/payments/robokassa/result").type("form")
      .send({ OutSum: outSum, InvId: "910002", SignatureValue: sig });
    expect(res.status).toBe(200);
    expect(res.text).toBe("OK910002");

    const fresh = await prisma.payment.findUnique({ where: { id: payment.id } });
    expect(fresh.status).toBe("succeeded");
    const sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(sub.plan).toBe("starter");
    expect(sub.status).toBe("active");
  });

  test("повторный вебхук не зачисляет пополнение дважды", async () => {
    const user = await prisma.user.create({
      data: { email: "topup@test.local", passwordHash: await bcrypt.hash("password123", 10), role: "client" },
    });
    const sub = await prisma.subscription.create({ data: { userId: user.id, plan: "free", status: "inactive" } });
    await prisma.payment.create({
      data: {
        subscriptionId: sub.id, provider: "robokassa", invId: 910010, providerPaymentId: "910010",
        productType: "balance_topup", productMeta: {}, amountRub: 100, status: "pending",
      },
    });
    const outSum = "100.00";
    const sig = robokassa.resultSignature({ outSum, invId: "910010", shp: {} });
    for (let i = 0; i < 2; i++) {
      const res = await request(app).post("/api/payments/robokassa/result").type("form")
        .send({ OutSum: outSum, InvId: "910010", SignatureValue: sig });
      expect(res.status).toBe(200);
    }
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(Number(fresh.balanceRub)).toBe(100);

    // Ledger: один платёж = одна topup-запись, повторный вебхук её не дублирует.
    const topups = await prisma.billingEntry.findMany({ where: { userId: user.id, kind: "topup" } });
    expect(topups).toHaveLength(1);
    expect(Number(topups[0].amountRub)).toBe(100);
  });

  test("продление хостинга добавляет дни к остатку", async () => {
    const { user, sub, payment } = await seedPendingPayment(910011, 490);
    const inFiveDays = new Date(Date.now() + 5 * 86400000);
    await prisma.subscription.update({ where: { id: sub.id }, data: { plan: "starter", status: "active", expiresAt: inFiveDays } });
    await prisma.payment.update({
      where: { id: payment.id },
      data: { productMeta: { plan: "starter", hosting: true, durationDays: 30, period: "month", productKey: "hosting_starter" } },
    });
    const outSum = "490.00";
    const sig = robokassa.resultSignature({ outSum, invId: "910011", shp: {} });
    const res = await request(app).post("/api/payments/robokassa/result").type("form")
      .send({ OutSum: outSum, InvId: "910011", SignatureValue: sig });
    expect(res.status).toBe(200);
    const fresh = await prisma.subscription.findUnique({ where: { userId: user.id } });
    const days = Math.round((fresh.expiresAt.getTime() - Date.now()) / 86400000);
    expect(days).toBeGreaterThanOrEqual(34);
    expect(days).toBeLessThanOrEqual(35);
    expect(fresh.autoRenew).toBe(false);
  });

  test("неверная подпись — 403", async () => {
    await seedPendingPayment(910003, 490);
    const res = await request(app).post("/api/payments/robokassa/result").type("form")
      .send({ OutSum: "490.00", InvId: "910003", SignatureValue: "0".repeat(32) });
    expect(res.status).toBe(403);
  });
});


describe("Бэкапы и тестовая копия", () => {
  async function createProjectWithFile(agent, csrf, name) {
    const r = await agent.post("/api/projects").set("X-CSRF-Token", csrf).send({ name, type: "static" });
    expect(r.status).toBe(200);
    const id = r.body.project.id;
    const put = await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>backup-test</h1>" });
    expect(put.status).toBe(200);
    return id;
  }

  test("бэкап: создать, список, восстановить", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "backup@test.local", password: "password123", displayName: "B", consent: true });
    const id = await createProjectWithFile(agent, csrf, "Backup Site");

    const created = await agent.post(`/api/projects/${id}/backups`).set("X-CSRF-Token", csrf);
    expect(created.status).toBe(200);
    expect(created.body.backup.name).toMatch(/^backup-\d{8}-\d{6}\.tar\.gz$/);

    const list = await agent.get(`/api/projects/${id}/backups`);
    expect(list.status).toBe(200);
    expect(list.body.backups.length).toBeGreaterThan(0);

    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>changed</h1>" });
    const restore = await agent.post(`/api/projects/${id}/backups/${created.body.backup.name}/restore`)
      .set("X-CSRF-Token", csrf);
    expect(restore.status).toBe(200);
    const file = await agent.get(`/api/projects/${id}/file?path=index.html`);
    expect(file.body.content).toBe("<h1>backup-test</h1>");
  });

  test("тестовая копия: создать и опубликовать", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "staging@test.local", password: "password123", displayName: "S", consent: true });
    const id = await createProjectWithFile(agent, csrf, "Staging Site");

    const st = await agent.post(`/api/projects/${id}/staging`).set("X-CSRF-Token", csrf);
    expect(st.status).toBe(200);
    expect(st.body.url).toBe(`/p/${id}-stage/`);

    const status = await agent.get(`/api/projects/${id}/staging`);
    expect(status.body.exists).toBe(true);

    const promote = await agent.post(`/api/projects/${id}/staging/promote`).set("X-CSRF-Token", csrf);
    expect(promote.status).toBe(200);
    const file = await agent.get(`/api/projects/${id}/file?path=index.html`);
    expect(file.body.content).toBe("<h1>backup-test</h1>");
  });
});

// Фаза 2.2: diff последней задачи агента и «Отклонить» (git revert).
describe("Изменения агента: diff и отклонение", () => {
  test("diff отдаётся, revert возвращает предыдущую версию", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "diff@test.local", password: "password123", displayName: "D", consent: true });

    const created = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Diff Site", type: "static" });
    expect(created.status).toBe(200);
    const id = created.body.project.id;

    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>v1</h1>" });

    const dir = path.join(config.sitesRoot, id);
    await gitUtils.ensureGitRepo(dir); // коммит v1
    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>v2</h1>" });
    await gitUtils.commitChanges(dir, "Agent: тестовое изменение");

    const diff = await agent.get(`/api/projects/${id}/diff`);
    expect(diff.status).toBe(200);
    expect(diff.body.files).toContain("index.html");
    expect(diff.body.diff).toContain("+<h1>v2</h1>");
    expect(diff.body.subject).toContain("Agent:");

    const rev = await agent.post(`/api/projects/${id}/revert`)
      .set("X-CSRF-Token", csrf).send({});
    expect(rev.status).toBe(200);
    expect(rev.body.ok).toBe(true);

    const file = await agent.get(`/api/projects/${id}/file?path=index.html`);
    expect(file.body.content).toBe("<h1>v1</h1>");

    const after = await agent.get(`/api/projects/${id}/diff`);
    expect(after.body.diff).toBe("");
  });
});

// История версий (P3, 2026-11-06): список коммитов Git и восстановление
// выбранной версии — эндпоинты, на которых построен UI «⟲ История» в IDE.
describe("История версий: список и восстановление", () => {
  test("versions отдаёт коммиты, restore возвращает файл к выбранной версии", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "versions@test.local", password: "password123", displayName: "V", consent: true });

    const created = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Versions Site", type: "static" });
    expect(created.status).toBe(200);
    const id = created.body.project.id;

    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>v1</h1>" });
    const dir = path.join(config.sitesRoot, id);
    await gitUtils.ensureGitRepo(dir); // Initial commit (v1)

    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>v2</h1>" });
    await gitUtils.commitChanges(dir, "Agent: вторая версия");

    const list = await agent.get(`/api/projects/${id}/versions`);
    expect(list.status).toBe(200);
    expect(list.body.ok).toBe(true);
    expect(list.body.versions.length).toBeGreaterThanOrEqual(2);
    expect(list.body.versions[0].subject).toContain("Agent:");
    expect(list.body.versions[0].hash).toMatch(/^[0-9a-f]{40}$/);
    const initial = list.body.versions.find((v) => v.subject === "Initial commit");
    expect(initial).toBeTruthy();

    const restore = await agent.post(`/api/projects/${id}/versions/${initial.hash}/restore`)
      .set("X-CSRF-Token", csrf);
    expect(restore.status).toBe(200);
    expect(restore.body.ok).toBe(true);
    expect(restore.body.restored).toBe(initial.hash);

    const file = await agent.get(`/api/projects/${id}/file?path=index.html`);
    expect(file.body.content).toBe("<h1>v1</h1>");
  });

  test("versions чужого проекта — 404", async () => {
    const owner = request.agent(app);
    const csrf = await getCsrf(owner);
    await owner.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "versions-owner@test.local", password: "password123", displayName: "O", consent: true });
    const created = await owner.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Owner Site", type: "static" });
    const id = created.body.project.id;

    const stranger = request.agent(app);
    const csrf2 = await getCsrf(stranger);
    await stranger.post("/api/auth/register").set("X-CSRF-Token", csrf2)
      .send({ email: "versions-stranger@test.local", password: "password123", displayName: "S", consent: true });

    const list = await stranger.get(`/api/projects/${id}/versions`);
    expect(list.status).toBe(404);
    const restore = await stranger.post(`/api/projects/${id}/versions/deadbeefdeadbeef/restore`)
      .set("X-CSRF-Token", csrf2);
    expect(restore.status).toBe(404);
  });
});

// Хостинг снят с продукта: старые эндпоинты отвечают 410, а revert/restore
// больше не переводят legacy live-проекты в вечный «deploying».
describe("Хостинг-контур закрыт (410, статусы не портятся)", () => {
  test("API-ключ не может заказать деплой — 410 вместо ложного успеха", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "deploy410@test.local", password: "password123", displayName: "D", consent: true });
    const created = await agent.post("/api/integrations/keys").set("X-CSRF-Token", csrf)
      .send({ name: "тестовый ключ" });
    expect(created.status).toBe(201);

    const res = await request(app).post("/api/integrations/deploy")
      .set("Authorization", "Bearer " + created.body.secret)
      .send({ name: "Site", repoUrl: "https://github.com/x/y.git" });
    expect(res.status).toBe(410);
    expect(res.body.error).toContain("не предоставляются");
  });

  test("генерация сайта по описанию закрыта — 410, путь через IDE", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "gen410@test.local", password: "password123", displayName: "G", consent: true });
    const created = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Gen Site", type: "static" });
    expect(created.status).toBe(200);

    const res = await agent.post(`/api/projects/${created.body.project.id}/generate`)
      .set("X-CSRF-Token", csrf)
      .send({ description: "лендинг кофейни" });
    expect(res.status).toBe(410);
    expect(res.body.hint).toContain("/neobrain/ide");
  });

  test("revert не переводит legacy live-проект в «deploying»", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "status410@test.local", password: "password123", displayName: "S", consent: true });
    const created = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Live Site", type: "static" });
    expect(created.status).toBe(200);
    const id = created.body.project.id;
    await prisma.project.update({ where: { id }, data: { status: "live" } });

    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>v1</h1>" });
    const dir = path.join(config.sitesRoot, id);
    await gitUtils.ensureGitRepo(dir);
    await agent.put(`/api/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>v2</h1>" });
    await gitUtils.commitChanges(dir, "Agent: v2");

    const rev = await agent.post(`/api/projects/${id}/revert`)
      .set("X-CSRF-Token", csrf).send({});
    expect(rev.status).toBe(200);
    expect(rev.body.ok).toBe(true);

    const after = await prisma.project.findUnique({ where: { id }, select: { status: true } });
    expect(after.status).toBe("live"); // хостинг снят: статус не трогаем
  });
});

// Панель эффективности агента: только admin, отдаёт полную структуру.
describe("Метрики эффективности агента (только admin)", () => {
  test("клиент получает 403, админ — 200 со структурой", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "agentmetrics@test.local", password: "password123", displayName: "M", consent: true });

    const denied = await agent.get("/api/admin/agent-effectiveness");
    expect(denied.status).toBe(403);

    await prisma.user.update({ where: { email: "agentmetrics@test.local" }, data: { role: "admin" } });
    const ok = await agent.get("/api/admin/agent-effectiveness");
    expect(ok.status).toBe(200);
    expect(ok.body.ok).toBe(true);
    expect(ok.body.totals).toHaveProperty("tasks");
    expect(ok.body.totals).toHaveProperty("successRate");
    expect(ok.body.cost).toHaveProperty("avgRub");
    expect(ok.body.retention).toHaveProperty("usersWithTasks");
    expect(ok.body).toHaveProperty("medianDurationMs");
    expect(ok.body.events).toBeDefined();
    expect(ok.body.trend).toHaveLength(7);
  });
});

// Смена email и удаление аккаунта (152-ФЗ) + уведомления о задачах агента.
describe("Аккаунт: смена email, удаление, уведомления о задачах", () => {
  test("смена email: неверный пароль — 400, занятый — 400, успех — 200", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "chmail@test.local", password: "password123", displayName: "E", consent: true });
    // Второй пользователь — отдельной сессией, чтобы не перетереть первую.
    const other = request.agent(app);
    const csrf2 = await getCsrf(other);
    await other.post("/api/auth/register").set("X-CSRF-Token", csrf2)
      .send({ email: "taken@test.local", password: "password123", displayName: "T", consent: true });

    const badPwd = await agent.post("/api/auth/email").set("X-CSRF-Token", csrf)
      .send({ newEmail: "new@test.local", password: "wrong-password" });
    expect(badPwd.status).toBe(400);

    const taken = await agent.post("/api/auth/email").set("X-CSRF-Token", csrf)
      .send({ newEmail: "taken@test.local", password: "password123" });
    expect(taken.status).toBe(400);

    const ok = await agent.post("/api/auth/email").set("X-CSRF-Token", csrf)
      .send({ newEmail: "new@test.local", password: "password123" });
    expect(ok.status).toBe(200);
    expect(ok.body.email).toBe("new@test.local");
    const me = await agent.get("/api/auth/me");
    expect(me.body.user.email).toBe("new@test.local");
  });

  test("удаление аккаунта: неверный пароль — 400; успех — пользователь и проекты исчезают, сессия гасится", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "delme@test.local", password: "password123", displayName: "D", consent: true });
    const proj = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Will be deleted", type: "static" });
    expect(proj.status).toBe(200);
    const projectId = proj.body.project.id;

    const bad = await agent.delete("/api/auth/account").set("X-CSRF-Token", csrf)
      .send({ password: "nope" });
    expect(bad.status).toBe(400);

    const ok = await agent.delete("/api/auth/account").set("X-CSRF-Token", csrf)
      .send({ password: "password123" });
    expect(ok.status).toBe(200);

    const gone = await prisma.user.findUnique({ where: { email: "delme@test.local" } });
    expect(gone).toBeNull();
    const projGone = await prisma.project.findUnique({ where: { id: projectId } });
    expect(projGone).toBeNull();
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(401);
  });

  test("уведомления содержат завершённые задачи агента", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "notif@test.local", password: "password123", displayName: "N", consent: true });
    const user = await prisma.user.findUnique({ where: { email: "notif@test.local" } });
    await prisma.agentTask.create({
      data: { userId: user.id, instruction: "Поправь заголовок", status: "completed", costRub: 0.5 },
    });

    const res = await agent.get("/api/notifications");
    expect(res.status).toBe(200);
    const taskItem = res.body.items.find((i) => i.type === "task_ok");
    expect(taskItem).toBeTruthy();
    expect(taskItem.title).toContain("выполнена");
    expect(taskItem.url).toContain("/neobrain/ide?task=");
  });
});

// IDE: переименование, удаление и поиск по содержимому файлов.
describe("IDE: rename/delete/поиск файлов", () => {
  async function setupProject(agent, csrf, email) {
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email, password: "password123", displayName: "F", consent: true });
    const created = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Files Site", type: "static" });
    const id = created.body.project.id;
    await agent.put(`/api/ide/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "old.js", content: "const marker = 'findme-xyz';" });
    await agent.put(`/api/ide/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "other.txt", content: "просто текст" });
    return id;
  }

  test("переименование файла: старый 404, новый читается", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const id = await setupProject(agent, csrf, "idefiles@test.local");

    const ren = await agent.post(`/api/ide/projects/${id}/file/rename`).set("X-CSRF-Token", csrf)
      .send({ path: "old.js", newPath: "renamed.js" });
    expect(ren.status).toBe(200);

    const oldFile = await agent.get(`/api/ide/projects/${id}/file?path=old.js`);
    expect(oldFile.status).toBe(404);
    const newFile = await agent.get(`/api/ide/projects/${id}/file?path=renamed.js`);
    expect(newFile.status).toBe(200);
    expect(newFile.body.content).toContain("findme-xyz");
  });

  test("удаление файла: файл исчезает, чужой проект — 404", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const id = await setupProject(agent, csrf, "idedel@test.local");

    const del = await agent.delete(`/api/ide/projects/${id}/file?path=other.txt`).set("X-CSRF-Token", csrf);
    expect(del.status).toBe(200);
    const gone = await agent.get(`/api/ide/projects/${id}/file?path=other.txt`);
    expect(gone.status).toBe(404);

    // Чужой проект: projectAccessParam отдаёт 404 ещё до контроллера.
    const stranger = request.agent(app);
    const csrf2 = await getCsrf(stranger);
    await stranger.post("/api/auth/register").set("X-CSRF-Token", csrf2)
      .send({ email: "idedel2@test.local", password: "password123", displayName: "S", consent: true });
    const denied = await stranger.delete(`/api/ide/projects/${id}/file?path=old.js`).set("X-CSRF-Token", csrf2);
    expect(denied.status).toBe(404);
  });

  test("поиск находит содержимое, короткий запрос — 400", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const id = await setupProject(agent, csrf, "idesearch@test.local");

    const short = await agent.get(`/api/ide/projects/${id}/search?q=x`);
    expect(short.status).toBe(400);

    const found = await agent.get(`/api/ide/projects/${id}/search?q=findme-xyz`);
    expect(found.status).toBe(200);
    expect(found.body.total).toBeGreaterThanOrEqual(1);
    expect(found.body.results[0].path).toContain("old.js");

    const none = await agent.get(`/api/ide/projects/${id}/search?q=no-such-string-zzz`);
    expect(none.status).toBe(200);
    expect(none.body.total).toBe(0);
  });
});

// Шеринг-ссылка: превью черновика для клиента без входа.
describe("Шеринг-ссылка на проект", () => {
  test("создать → аноним видит по токену; без токена и после отзыва — 404", async () => {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "share@test.local", password: "password123", displayName: "S", consent: true });
    const created = await agent.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Share Site", type: "static" });
    expect(created.status).toBe(200);
    const id = created.body.project.id;
    await agent.put(`/api/ide/projects/${id}/file`).set("X-CSRF-Token", csrf)
      .send({ path: "index.html", content: "<h1>share-me</h1>" });

    const anon = request.agent(app);
    // Черновик без токена анониму закрыт.
    const denied = await anon.get(`/p/${id}/index.html`);
    expect(denied.status).toBe(404);

    const link = await agent.post(`/api/projects/${id}/share-link`).set("X-CSRF-Token", csrf).send({});
    expect(link.status).toBe(200);
    expect(link.body.url).toContain(`/p/${id}/?share=`);

    const token = new URLSearchParams(link.body.url.split("?")[1]).get("share");
    const ok = await anon.get(`/p/${id}/index.html?share=${token}`);
    expect(ok.status).toBe(200);
    expect(ok.text).toContain("share-me");

    const revoke = await agent.delete(`/api/projects/${id}/share-link`).set("X-CSRF-Token", csrf);
    expect(revoke.status).toBe(200);
    expect(revoke.body.revoked).toBe(true);
    const after = await anon.get(`/p/${id}/index.html?share=${token}`);
    expect(after.status).toBe(404);
  });

  test("чужой проект — 404", async () => {
    const owner = request.agent(app);
    const csrf = await getCsrf(owner);
    await owner.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "share-owner@test.local", password: "password123", displayName: "O", consent: true });
    const created = await owner.post("/api/projects").set("X-CSRF-Token", csrf)
      .send({ name: "Owner Share", type: "static" });
    const id = created.body.project.id;

    const stranger = request.agent(app);
    const csrf2 = await getCsrf(stranger);
    await stranger.post("/api/auth/register").set("X-CSRF-Token", csrf2)
      .send({ email: "share-stranger@test.local", password: "password123", displayName: "S", consent: true });
    const denied = await stranger.post(`/api/projects/${id}/share-link`).set("X-CSRF-Token", csrf2).send({});
    expect(denied.status).toBe(404);
  });
});

async function seedTestLearnCourse() {
  return prisma.course.create({
    data: {
      slug: "test-learn",
      title: "Test Learn",
      description: "test",
      level: "beginner",
      track: "web",
      published: true,
      lessons: {
        create: {
          slug: "hello",
          title: "Hello",
          content: "# Test",
          sortOrder: 1,
          starterFiles: [{ path: "index.html", content: "<html><body></body></html>" }],
          checks: [
            { type: "file_contains", path: "index.html", value: "<h1" },
            { type: "file_contains", path: "index.html", value: "<p" },
          ],
        },
      },
    },
    include: { lessons: true },
  });
}

describe("NeoBrain Learn API", () => {
  test("GET /api/learn/courses — каталог", async () => {
    await seedTestLearnCourse();
    const res = await request(app).get("/api/learn/courses");
    expect(res.status).toBe(200);
    expect(res.body.courses.length).toBeGreaterThan(0);
    expect(res.body.tracks.web).toBeTruthy();
  });

  test("POST /api/learn/check — успех и прогресс", async () => {
    const course = await seedTestLearnCourse();
    const lesson = course.lessons[0];
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "learner@test.local", password: "password123" , consent: true });

    const fail = await agent.post("/api/learn/check").set("X-CSRF-Token", csrf).send({
      courseSlug: course.slug,
      lessonSlug: lesson.slug,
      files: [{ path: "index.html", content: "<html><body><h1>Hi</h1></body></html>" }],
    });
    expect(fail.status).toBe(200);
    expect(fail.body.passed).toBe(false);

    const ok = await agent.post("/api/learn/check").set("X-CSRF-Token", csrf).send({
      courseSlug: course.slug,
      lessonSlug: lesson.slug,
      files: [{ path: "index.html", content: "<html><body><h1>Hi</h1><p>ok</p></body></html>" }],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.passed).toBe(true);

    const prog = await agent.get("/api/learn/progress");
    expect(prog.body.passedLessonIds).toContain(lesson.id);
    expect(prog.body.profile.xp).toBeGreaterThan(0);

    const row = await prisma.lessonProgress.findUnique({
      where: { userId_lessonId: { userId: reg.body.user.id, lessonId: lesson.id } },
    });
    expect(row?.passed).toBe(true);
  });

  test("POST /api/learn/mentor — ответ ИИ", async () => {
    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      if (String(url).endsWith("/complete")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            model: "mock",
            tier: "cheap",
            text: "Попробуй добавить тег h1 в body.",
            promptTokens: 5,
            outputTokens: 5,
            costRub: 0,
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });

    const course = await seedTestLearnCourse();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const res = await agent.post("/api/learn/mentor").set("X-CSRF-Token", csrf).send({
      courseSlug: course.slug,
      lessonSlug: course.lessons[0].slug,
      message: "Не понимаю задание",
    });
    expect(res.status).toBe(200);
    expect(res.body.response).toContain("h1");
    jest.restoreAllMocks();
  });

  test("GET /api/learn/profile — XP и streak", async () => {
    const course = await seedTestLearnCourse();
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email: "learnprofile@test.local", password: "password123" , consent: true });

    await agent.post("/api/learn/check").set("X-CSRF-Token", csrf).send({
      courseSlug: course.slug,
      lessonSlug: course.lessons[0].slug,
      files: [{ path: "index.html", content: "<html><body><h1>Hi</h1><p>ok</p></body></html>" }],
    });

    const res = await agent.get("/api/learn/profile");
    expect(res.status).toBe(200);
    expect(res.body.profile.xp).toBeGreaterThan(0);
    expect(res.body.profile.level).toBeGreaterThanOrEqual(1);
  });

  test("GET /api/learn/progress без входа — 401", async () => {
    const res = await request(app).get("/api/learn/progress");
    expect(res.status).toBe(401);
  });
});

describe("История задач ИИ-агента (/api/agent/tasks)", () => {
  async function registerAgent(email) {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email, password: "password123", consent: true });
    return { agent, csrf, user: reg.body.user };
  }

  test("GET /api/agent/tasks — список своих задач (пустой)", async () => {
    const { agent } = await registerAgent("tasks@test.local");
    const res = await agent.get("/api/agent/tasks");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.tasks).toEqual([]);
  });

  test("GET /api/agent/tasks/:id — только свою задачу; чужую — 404", async () => {
    const a = await registerAgent("tasksa@test.local");
    const b = await registerAgent("tasksb@test.local");
    const task = await prisma.agentTask.create({
      data: {
        userId: a.user.id,
        taskType: "agent",
        instruction: "Почини кнопку на главной",
        result: "Готово",
        model: "deepseek-chat",
        costRub: 0.5,
      },
    });
    const mine = await a.agent.get(`/api/agent/tasks/${task.id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.task.instruction).toBe("Почини кнопку на главной");

    const other = await b.agent.get(`/api/agent/tasks/${task.id}`);
    expect(other.status).toBe(404);
  });

  test("GET /api/agent/tasks без входа — 401", async () => {
    const res = await request(app).get("/api/agent/tasks");
    expect(res.status).toBe(401);
  });

  test("GET задачи отдаёт сохранённый trace", async () => {
    const { agent, user } = await registerAgent("tasktrace@test.local");
    const trace = { meta: { model: "mock" }, durationMs: 12, events: [{ type: "llm_call", at: 1 }] };
    const task = await prisma.agentTask.create({
      data: {
        userId: user.id,
        taskType: "agent",
        instruction: "трассировка",
        trace,
      },
    });
    const res = await agent.get(`/api/agent/tasks/${task.id}`);
    expect(res.status).toBe(200);
    expect(res.body.task.trace).toEqual(trace);
  });
});

// Durable runtime: idempotency create, outbox→queue, отмена до выполнения.
describe("Agent Runtime: outbox, idempotency, cancel", () => {
  beforeEach(() => {
    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      if (String(url).endsWith("/quote")) {
        return { ok: true, status: 200, json: async () => ({ model: "mock", promptTokens: 10, costRub: 0.05, maxCostRub: 0.2 }) };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  async function registerAgent(email) {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email, password: "password123", consent: true });
    return { agent, csrf, user: reg.body.user };
  }

  test("повторный POST /api/agent/tasks с clientRequestId не создаёт дубль", async () => {
    const { agent, csrf } = await registerAgent("idem@test.local");
    const clientRequestId = require("crypto").randomUUID();
    const body = { instruction: "Сделай лендинг", mode: "build", clientRequestId };
    const first = await agent.post("/api/agent/tasks").set("X-CSRF-Token", csrf).send(body);
    const second = await agent.post("/api/agent/tasks").set("X-CSRF-Token", csrf).send(body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.deduplicated).toBe(true);
    expect(second.body.task.id).toBe(first.body.task.id);
    expect(await prisma.agentTask.count()).toBe(1);
  });

  test("start → 202 + outbox dispatched, cancel до worker'а отменяет и снимает hold", async () => {
    const { agent, csrf, user } = await registerAgent("cancel@test.local");
    await prisma.user.update({ where: { id: user.id }, data: { balanceRub: 10, freeAttemptsLeft: 0 } });

    const created = await agent.post("/api/agent/tasks").set("X-CSRF-Token", csrf)
      .send({ instruction: "Сделай лендинг", mode: "build" });
    expect(created.status).toBe(201);

    const run = await agent.post(`/api/agent/tasks/${created.body.task.id}/run`)
      .set("X-CSRF-Token", csrf).send({});
    expect(run.status).toBe(202);
    expect(run.body.status).toBe("queued");
    expect(run.body.dispatched).toBe(true);

    const queued = await prisma.agentTask.findUnique({ where: { id: created.body.task.id } });
    expect(queued.status).toBe("queued");
    expect(Number(queued.reservedRub)).toBeGreaterThan(0);
    const outbox = await prisma.agentTaskOutbox.findFirst({ where: { taskId: queued.id } });
    expect(outbox.status).toBe("dispatched");

    const reservedBefore = Number((await prisma.user.findUnique({ where: { id: user.id } })).reservedRub);
    expect(reservedBefore).toBeGreaterThan(0);
    const holdEntry = await prisma.billingEntry.findFirst({ where: { taskId: queued.id, kind: "hold" } });
    expect(holdEntry).toBeTruthy();
    expect(Number(holdEntry.amountRub)).toBe(reservedBefore);

    const cancel = await agent.post(`/api/agent/tasks/${queued.id}/cancel`)
      .set("X-CSRF-Token", csrf).send({});
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe("cancelled");

    const after = await prisma.agentTask.findUnique({ where: { id: queued.id } });
    expect(after.status).toBe("cancelled");
    expect(Number(after.reservedRub)).toBe(0);
    const u = await prisma.user.findUnique({ where: { id: user.id } });
    expect(Number(u.reservedRub)).toBe(0);
    const releaseEntry = await prisma.billingEntry.findFirst({ where: { taskId: queued.id, kind: "release" } });
    expect(releaseEntry).toBeTruthy();
    expect(Number(releaseEntry.amountRub)).toBe(reservedBefore);
  });

  test("cancel у running только ставит флаг, задачу завершает worker", async () => {
    const { agent, csrf, user } = await registerAgent("cancel-run@test.local");
    const task = await prisma.agentTask.create({
      data: {
        userId: user.id,
        taskType: "agent",
        instruction: "долгая задача",
        status: "running",
        agentRole: "developer",
      },
    });
    const res = await agent.post(`/api/agent/tasks/${task.id}/cancel`).set("X-CSRF-Token", csrf).send({});
    expect(res.status).toBe(202);
    expect(res.body.status).toBe("cancelling");
    const fresh = await prisma.agentTask.findUnique({ where: { id: task.id } });
    expect(fresh.cancelRequested).toBe(true);
    expect(fresh.status).toBe("running");
  });

  test("legacy /api/agent/run с taskId делегирует в durable 202", async () => {
    const { agent, csrf, user } = await registerAgent("legacy-run@test.local");
    await prisma.user.update({ where: { id: user.id }, data: { balanceRub: 10, freeAttemptsLeft: 0 } });
    const created = await agent.post("/api/agent/tasks").set("X-CSRF-Token", csrf)
      .send({ instruction: "Сделай лендинг", mode: "build" });
    expect(created.status).toBe(201);
    const run = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf)
      .send({ taskId: created.body.task.id, instruction: "Сделай лендинг" });
    expect(run.status).toBe(202);
    expect(run.body.status).toBe("queued");
    expect(run.headers.deprecation).toBe("true");
    const fresh = await prisma.agentTask.findUnique({ where: { id: created.body.task.id } });
    expect(fresh.status).toBe("queued");
    expect(Number(fresh.reservedRub)).toBeGreaterThan(0); // hold не обнулён legacy-finally
    const outbox = await prisma.agentTaskOutbox.findFirst({ where: { taskId: fresh.id } });
    expect(outbox).toBeTruthy();
    // Снимаем job через штатную отмену и убираем задачу из тестовой БД.
    await agent.post(`/api/agent/tasks/${fresh.id}/cancel`).set("X-CSRF-Token", csrf).send({});
    await prisma.agentTask.delete({ where: { id: fresh.id } });
  });

  test("legacy /run без taskId: 202, вход сохраняется, повтор идемпотентен", async () => {
    const { agent, csrf, user } = await registerAgent("legacy-direct@test.local");
    await prisma.user.update({ where: { id: user.id }, data: { balanceRub: 10, freeAttemptsLeft: 0 } });
    const clientRequestId = require("crypto").randomUUID();
    const body = {
      instruction: "Сделай лендинг",
      diffText: "- old\n+ new",
      attachments: [{ name: "a.txt", content: "hello" }],
      history: [{ role: "user", content: "привет" }],
      settings: { temperature: 0.3, dialogue: true },
      clientRequestId,
    };
    const first = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf).send(body);
    expect(first.status).toBe(202);
    expect(first.body.taskId).toBeTruthy();
    const task = await prisma.agentTask.findUnique({ where: { id: first.body.taskId } });
    expect(task.diffText).toBe("- old\n+ new");
    expect(task.attachments).toEqual([{ name: "a.txt", content: "hello" }]);
    expect(task.history).toEqual([{ role: "user", content: "привет" }]);
    expect(task.settings).toEqual({ temperature: 0.3, dialogue: true });
    expect(task.clientRequestId).toBe(clientRequestId);

    const second = await agent.post("/api/agent/run").set("X-CSRF-Token", csrf).send(body);
    expect(second.status).toBe(202);
    expect(second.body.deduplicated).toBe(true);
    expect(second.body.taskId).toBe(first.body.taskId);
    expect(await prisma.agentTask.count({ where: { clientRequestId } })).toBe(1);

    await agent.post(`/api/agent/tasks/${task.id}/cancel`).set("X-CSRF-Token", csrf).send({});
    await prisma.agentTask.delete({ where: { id: task.id } });
  });

  test("/api/agent/run/stream авторизованный → 202 JSON, а не SSE", async () => {
    const { agent, csrf, user } = await registerAgent("stream-durable@test.local");
    await prisma.user.update({ where: { id: user.id }, data: { balanceRub: 10, freeAttemptsLeft: 0 } });
    const res = await agent.post("/api/agent/run/stream").set("X-CSRF-Token", csrf)
      .send({ instruction: "Проверка stream → durable", model: "mock" });
    expect(res.status).toBe(202);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body.taskId).toBeTruthy();
    await agent.post(`/api/agent/tasks/${res.body.taskId}/cancel`).set("X-CSRF-Token", csrf).send({});
    await prisma.agentTask.delete({ where: { id: res.body.taskId } });
  });
});

describe("Отчёты SEO и PDF (/api/seo/reports)", () => {
  async function registerAgent(email) {
    const agent = request.agent(app);
    const csrf = await getCsrf(agent);
    const reg = await agent.post("/api/auth/register").set("X-CSRF-Token", csrf)
      .send({ email, password: "password123", consent: true });
    return { agent, csrf, user: reg.body.user };
  }

  test("GET /api/seo/reports — список своих отчётов", async () => {
    const { agent, user } = await registerAgent("reports@test.local");
    await prisma.seoAuditReport.create({
      data: {
        userId: user.id,
        title: "SEO-аудит",
        summary: { total: 2, withIssues: 1 },
        results: [{ url: "https://example.com", status: 200, issues: [] }],
        urlCount: 2,
        withIssues: 1,
      },
    });
    const res = await agent.get("/api/seo/reports");
    expect(res.status).toBe(200);
    expect(res.body.reports).toHaveLength(1);
    expect(res.body.reports[0].clean).toBe(1);
  });

  test("GET /api/seo/reports/:id/pdf — application/pdf с кириллицей", async () => {
    const { agent, user } = await registerAgent("pdf@test.local");
    const report = await prisma.seoAuditReport.create({
      data: {
        userId: user.id,
        title: "SEO-аудит сайта",
        summary: { total: 1, withIssues: 0 },
        results: [
          {
            url: "https://example.com",
            status: 200,
            ms: 100,
            ok: true,
            title: "Заголовок",
            description: "Описание",
            h1: "H1",
            issues: [],
          },
        ],
        urlCount: 1,
        withIssues: 0,
      },
    });
    const res = await agent.get(`/api/seo/reports/${report.id}/pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/pdf");
    const body = res.body;
    expect(Buffer.isBuffer(body) || typeof body === "object").toBe(true);
    // PDF должен быть >10КБ (встроенный шрифт) и начинаться с %PDF-.
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    expect(buf.length).toBeGreaterThan(10000);
    expect(buf.slice(0, 5).toString()).toBe("%PDF-");
  });

  test("GET /api/seo/reports/:id/pdf чужого отчёта — 404 (изоляция)", async () => {
    const a = await registerAgent("pdfa@test.local");
    const b = await registerAgent("pdfb@test.local");
    const report = await prisma.seoAuditReport.create({
      data: {
        userId: a.user.id,
        title: "Секретный отчёт",
        summary: { total: 1, withIssues: 1 },
        results: [],
        urlCount: 1,
        withIssues: 1,
      },
    });
    const other = await b.agent.get(`/api/seo/reports/${report.id}/pdf`);
    expect(other.status).toBe(404);
  });
});
