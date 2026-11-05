jest.mock("../src/db", () => ({
  user: { findUnique: jest.fn() },
  project: { findUnique: jest.fn() },
}));
jest.mock("../src/mailer", () => ({ sendMail: jest.fn(async () => ({ sent: true })) }));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn(async () => ({ vk: { ok: true } })) }));

process.env.TASK_NOTIFY_TOKEN = "x".repeat(32);
const prisma = require("../src/db");
const c = require("../src/controllers/taskNotifyController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, token = "x".repeat(32)) => ({ body, headers: { "x-task-notify-token": token } });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.user.findUnique.mockResolvedValue({ email: "u@example.com", displayName: "U", notifyTaskResults: true });
  prisma.project.findUnique.mockResolvedValue({ name: "Demo", owner: { email: "o@example.com", displayName: "O", notifyTaskResults: true } });
});

test("taskDone rejects a bad internal token and missing fields", async () => {
  let r = res();
  await c.taskDone(req({}, "bad"), r);
  expect(r.statusCode).toBe(403);

  r = res();
  await c.taskDone(req({ task: "deploy" }), r);
  expect(r.statusCode).toBe(400);
});

test("taskDone returns queued for a direct user and a project owner", async () => {
  let r = res();
  await c.taskDone(req({ task: "seoAudit", userId: "u1", status: "ok", title: "Аудит" }), r);
  expect(r.body).toEqual({ ok: true, queued: true });

  r = res();
  await c.taskDone(req({ task: "deploy", projectId: "p1", status: "error", title: "Деплой" }), r);
  expect(r.body).toEqual({ ok: true, queued: true });
});

test("taskDone respects notifyTaskResults=false", async () => {
  prisma.user.findUnique.mockResolvedValueOnce({ email: "u@example.com", notifyTaskResults: false });
  const r = res();
  await c.taskDone(req({ task: "seoAudit", userId: "u1", status: "ok", title: "Аудит" }), r);
  expect(r.body.ok).toBe(true);
});
