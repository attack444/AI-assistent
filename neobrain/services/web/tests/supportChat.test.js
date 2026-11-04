// AI-чат поддержки: история, SSE-ответ и эскалация оператору.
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
const llm = require("../src/llm");
const app = require("../src/app");

const stamp = Date.now();
const made = [];

async function csrf(agent) {
  const res = await agent.get("/neobrain/login");
  const c = (res.headers["set-cookie"] || []).find((x) => x.startsWith("csrf="));
  return c ? c.split(";")[0].split("=")[1] : "";
}

async function register(email) {
  const agent = request.agent(app);
  const token = await csrf(agent);
  const res = await agent.post("/api/auth/register").set("X-CSRF-Token", token)
    .send({ email, password: "password123", consent: true });
  if (res.status !== 200) throw new Error(`register ${res.status}: ${JSON.stringify(res.body)}`);
  made.push(res.body.user.id);
  return { agent, token, id: res.body.user.id };
}

afterAll(async () => {
  await prisma.supportTicket.deleteMany({ where: { userId: { in: made } } }).catch(() => {});
  await prisma.supportConversation.deleteMany({ where: { userId: { in: made } } }).catch(() => {});
  await prisma.supportConversation.deleteMany({ where: { guestKey: { not: null } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made } } }).catch(() => {});
  await prisma.$disconnect();
  await redis.quit();
});

afterEach(() => jest.restoreAllMocks());

test("SSE-чат сохраняет историю и отвечает потоком", async () => {
  const user = await register(`support-chat-${stamp}@test.local`);
  jest.spyOn(llm, "completeStream").mockImplementation(async function* () {
    yield { type: "delta", delta: "Привет! " };
    yield { type: "delta", delta: "Чем помочь?" };
    yield { type: "done", model: "mock", promptTokens: 12, outputTokens: 4, costRub: 0 };
  });

  const empty = await user.agent.get("/api/support/chat/history");
  expect(empty.status).toBe(200);
  expect(empty.body.messages).toEqual([]);

  const res = await user.agent.post("/api/support/chat/stream")
    .set("X-CSRF-Token", user.token)
    .send({ message: "Как создать проект?" });
  expect(res.status).toBe(200);
  expect(res.text).toContain("event: delta");
  expect(res.text).toContain("Привет!");
  expect(res.text).toContain("event: done");

  const history = await user.agent.get("/api/support/chat/history");
  expect(history.status).toBe(200);
  expect(history.body.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  expect(history.body.messages[1].content).toContain("Чем помочь?");
});

test("гость получает свою историю по cookie", async () => {
  const guest = request.agent(app);
  const token = await csrf(guest);
  jest.spyOn(llm, "completeStream").mockImplementation(async function* () {
    yield { type: "delta", delta: "Гостевой ответ" };
    yield { type: "done", model: "mock", promptTokens: 3, outputTokens: 2, costRub: 0 };
  });

  const first = await guest.get("/api/support/chat/history");
  expect(first.status).toBe(200);
  const sid = (first.headers["set-cookie"] || []).find((x) => x.startsWith("support_sid="));
  expect(sid).toBeTruthy();

  const res = await guest.post("/api/support/chat/stream")
    .set("X-CSRF-Token", token)
    .send({ message: "Здравствуйте, как дела?" });
  expect(res.status).toBe(200);
  expect(res.text).toContain("Гостевой ответ");

  const history = await guest.get("/api/support/chat/history");
  expect(history.body.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
});

test("критичный вопрос эскалируется оператору", async () => {
  const user = await register(`support-escalate-${stamp}@test.local`);
  jest.spyOn(llm, "completeStream").mockImplementation(async function* () {
    yield { type: "delta", delta: "Передаю оператору." };
    yield { type: "done", model: "mock", promptTokens: 5, outputTokens: 3, costRub: 0 };
  });

  const res = await user.agent.post("/api/support/chat/stream")
    .set("X-CSRF-Token", user.token)
    .send({ message: "Не могу войти в аккаунт, помогите" });
  expect(res.status).toBe(200);
  expect(res.text).toContain("pending_admin");

  const conversation = await prisma.supportConversation.findFirst({ where: { userId: user.id } });
  expect(conversation.status).toBe("pending_admin");
  const ticket = await prisma.supportTicket.findFirst({ where: { conversationId: conversation.id } });
  expect(ticket).toBeTruthy();
});
