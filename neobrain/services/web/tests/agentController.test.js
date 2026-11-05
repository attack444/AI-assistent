jest.mock("../src/db", () => ({
  agentTask: { findFirst: jest.fn(), findMany: jest.fn(), delete: jest.fn() },
  agentChatSession: { create: jest.fn() },
  projectMemory: { create: jest.fn() },
  user: { findUnique: jest.fn() },
}));
jest.mock("../src/llm", () => ({ complete: jest.fn(), quote: jest.fn() }));
jest.mock("../src/queue", () => ({ addJob: jest.fn() }));
jest.mock("../src/config", () => ({}));
jest.mock("../src/utils/workspaceAccess", () => ({
  roleForProject: jest.fn(async () => ({ role: "owner" })),
  atLeast: jest.fn(() => true),
}));
jest.mock("../src/controllers/agentSettingsController", () => ({ getUserSettings: jest.fn() }));
jest.mock("../src/agentEventStore", () => ({ listTaskEvents: jest.fn() }));
jest.mock("../src/llmSettings", () => ({ get: jest.fn(() => ({})) }));

const prisma = require("../src/db");
const llm = require("../src/llm");
const c = require("../src/controllers/agentController");

function res() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
}
const req = (body = {}, params = {}, query = {}) => ({ body, params, query, user: { id: "u1" } });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.agentTask.findFirst.mockResolvedValue({ id: "t1", userId: "u1" });
  prisma.agentTask.findMany.mockResolvedValue([]);
  llm.quote.mockResolvedValue({ costRub: 5, maxCostRub: 7 });
  require("../src/agentEventStore").listTaskEvents.mockResolvedValue([]);
  prisma.agentTask.delete.mockResolvedValue({});
  prisma.user.findUnique.mockResolvedValue({ id: "u1" });
  prisma.agentChatSession.create.mockResolvedValue({ id: "s1" });
  prisma.projectMemory.create.mockResolvedValue({});
});

test("listTemplates returns the JSON file", () => {
  const r = res();
  c.listTemplates({}, r);
  expect(r.body.ok).toBe(true);
  expect(Object.keys(r.body).length).toBeGreaterThan(1);
  expect(r.headers["Cache-Control"]).toContain("max-age");
});

test("deleteTask returns 401/404 and deletes own task", async () => {
  let r = res();
  await c.deleteTask({ params: { id: "t1" }, user: null }, r);
  expect(r.statusCode).toBe(401);

  prisma.agentTask.findFirst.mockResolvedValueOnce(null);
  r = res();
  await c.deleteTask(req({}, { id: "t1" }), r);
  expect(r.statusCode).toBe(404);

  r = res();
  await c.deleteTask(req({}, { id: "t1" }), r);
  expect(r.body).toEqual({ ok: true });
  expect(prisma.agentTask.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
});

test("compress validates login/history and permission", async () => {
  let r = res();
  await c.compress({ body: {}, user: null }, r);
  expect(r.statusCode).toBe(401);

  r = res();
  await c.compress(req({ history: [] }), r);
  expect(r.statusCode).toBe(400);

  const access = require("../src/utils/workspaceAccess");
  access.roleForProject.mockResolvedValueOnce(null);
  r = res();
  await c.compress(req({ history: [{ role: "user", content: "x" }], projectId: "11111111-1111-4111-8111-111111111111" }), r);
  expect(r.statusCode).toBe(403);
});

test("compress stores a parsed summary and facts", async () => {
  llm.complete.mockResolvedValue({ text: '{"summary":"Кратко","facts":["Факт"]}' });
  const r = res();
  await c.compress(req({ history: [{ role: "user", content: "x" }], projectId: "11111111-1111-4111-8111-111111111111" }), r);
  expect(r.body).toMatchObject({ ok: true, sessionId: "s1", summary: "Кратко", facts: ["Факт"] });
  expect(prisma.projectMemory.create).toHaveBeenCalled();
});

test("listTasks/getTask/terminal/events expose only the user's tasks", async () => {
  prisma.agentTask.findMany.mockResolvedValue([{ id: "t1", costRub: "1.5", project: { name: "Demo" } }]);
  let r = res();
  await c.listTasks({ user: { id: "u1" }, query: {} }, r);
  expect(r.body.tasks[0].project).toBe("Demo");
  expect(r.body.tasks[0].costRub).toBe(1.5);

  r = res();
  await c.getTask(req({}, { id: "t1" }), r);
  expect(r.body.task.id).toBe("t1");

  r = res();
  await c.getTaskTerminal(req({}, { id: "t1" }), r);
  expect(r.body.task.logs).toEqual([]);

  r = res();
  await c.getTaskEvents(req({ query: {} }, { id: "t1" }), r);
  expect(r.body.events).toEqual([]);
});

test("getTask and getTaskEvents return 404 for missing tasks", async () => {
  prisma.agentTask.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.getTask(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);

  require("../src/agentEventStore").listTaskEvents.mockResolvedValueOnce(null);
  r = res();
  await c.getTaskEvents(req({ query: {} }, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);
});


test("quote returns the pricing estimate for build/plan modes", async () => {
  let r = res();
  await c.quote({ body: { instruction: "x", mode: "plan" }, user: { id: "u1" } }, r);
  expect(r.body).toMatchObject({ costRub: 5, maxCostRub: 7, mode: "plan", estimated: true });

  r = res();
  await c.quote({ body: { instruction: "x" }, user: { id: "u1" } }, r);
  expect(r.body.mode).toBe("build");
});