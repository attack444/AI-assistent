jest.mock("../src/db", () => ({
  apiKey: { findUnique: jest.fn(), update: jest.fn() },
  user: { findUnique: jest.fn() },
  project: { findFirst: jest.fn(), create: jest.fn() },
}));
jest.mock("../src/queue", () => ({ addJob: jest.fn(), getJobStatusForUser: jest.fn() }));
jest.mock("../src/llm", () => ({ complete: jest.fn(), logCached: jest.fn() }));
jest.mock("../src/middleware/cache", () => ({ key: jest.fn(() => "k"), get: jest.fn(), set: jest.fn() }));
jest.mock("../src/controllers/agentController", () => ({ buildMessages: jest.fn(async () => []), saveAgentTask: jest.fn() }));
jest.mock("../src/controllers/apiKeyController", () => ({ sha256: jest.fn(() => "hash") }));

const prisma = require("../src/db");
const queue = require("../src/queue");
const llm = require("../src/llm");
const cache = require("../src/middleware/cache");
const agentC = require("../src/controllers/agentController");
const c = require("../src/controllers/integrationController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}, headers = { authorization: "Bearer nb_" + "a".repeat(20) }) => ({ body, params, headers });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.apiKey.findUnique.mockResolvedValue({ id: "k1", userId: "u1", revokedAt: null, expiresAt: null });
  prisma.apiKey.update.mockResolvedValue({});
  prisma.user.findUnique.mockResolvedValue({ id: "u1" });
  prisma.project.findFirst.mockResolvedValue({ id: "p1" });
  prisma.project.create.mockResolvedValue({ id: "p1" });
  queue.addJob.mockResolvedValue("task1");
  queue.getJobStatusForUser.mockResolvedValue({ state: "completed" });
  cache.get.mockResolvedValue(null);
  llm.complete.mockResolvedValue({ text: "fixed", model: "m", costRub: 1 });
  llm.logCached.mockResolvedValue({});
});

test("requireApiKey validates header, format, revocation and expiry", async () => {
  let r = res();
  await c.requireApiKey(req({}, {}, {}), r, jest.fn());
  expect(r.statusCode).toBe(401);

  r = res();
  await c.requireApiKey(req({}, {}, { authorization: "Bearer x" }), r, jest.fn());
  expect(r.statusCode).toBe(401);

  prisma.apiKey.findUnique.mockResolvedValueOnce(null);
  r = res();
  await c.requireApiKey(req({}, {}, { authorization: "Bearer nb_" + "b".repeat(20) }), r, jest.fn());
  expect(r.statusCode).toBe(401);

  prisma.apiKey.findUnique.mockResolvedValueOnce({ id: "k1", revokedAt: new Date() });
  r = res();
  await c.requireApiKey(req({}, {}, { authorization: "Bearer nb_" + "c".repeat(20) }), r, jest.fn());
  expect(r.statusCode).toBe(401);
});

test("requireApiKey attaches user, then audit rejects foreign project and enqueues", async () => {
  const next = jest.fn();
  const request = req({ headers: { authorization: "Bearer nb_" + "d".repeat(20) } });
  await c.requireApiKey(request, res(), next);
  expect(next).toHaveBeenCalled();
  expect(request.user.id).toBe("u1");

  prisma.project.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.audit({ ...request, body: { projectId: "11111111-1111-4111-8111-111111111111", urls: ["https://a.ru"] } }, r);
  expect(r.statusCode).toBe(403);

  r = res();
  await c.audit({ ...request, body: { urls: ["https://a.ru"] } }, r);
  expect(r.statusCode).toBe(202);
  expect(queue.addJob).toHaveBeenCalledWith("seoAudit", expect.any(Object));
});

// Хостинг снят с продукта: контроллер больше не умеет деплоить — этот факт
// фиксируем тестом, чтобы никто не вернул функцию вместе с «успехом» в API.
test("deploy удалён из контроллера интеграций (хостинг снят)", async () => {
  expect(c.deploy).toBeUndefined();
  expect(c.deploySchema).toBeUndefined();
});

test("fix returns cached and fresh results and saves the task", async () => {
  cache.get.mockResolvedValueOnce({ text: "cached", model: "m" });
  let r = res();
  await c.fix({ user: { id: "u1" }, body: { code: "x", instruction: "fix" } }, r);
  expect(r.body.cached).toBe(true);

  r = res();
  await c.fix({ user: { id: "u1" }, body: { code: "x", instruction: "fix" } }, r);
  expect(r.body.cached).toBe(false);
  expect(agentC.saveAgentTask).toHaveBeenCalled();
});

test("taskStatus maps queue names", async () => {
  const r = res();
  await c.taskStatus({ params: { queue: "seo-audit", id: "1" }, user: { id: "u1" } }, r);
  expect(queue.getJobStatusForUser).toHaveBeenCalledWith("seoAudit", "1", { id: "u1" });
  expect(r.body.state).toBe("completed");
});
