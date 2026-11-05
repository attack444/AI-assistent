jest.mock("../src/db", () => ({
  game: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  gameRelease: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  pageStatic: { upsert: jest.fn() },
}));
jest.mock("../src/utils/audit", () => ({ recordAsync: jest.fn() }));
jest.mock("../src/queue", () => ({ addJob: jest.fn() }));
jest.mock("../src/llm", () => ({ complete: jest.fn() }));

const prisma = require("../src/db");
const queue = require("../src/queue");
const c = require("../src/controllers/cmsController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}) => ({ body, params, user: { id: "admin1" } });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.game.findMany.mockResolvedValue([]);
  prisma.game.findUnique.mockResolvedValue(null);
  prisma.game.create.mockResolvedValue({ id: "g1", slug: "demo", title: "Demo" });
  prisma.game.update.mockResolvedValue({ id: "g1", slug: "demo", title: "Demo" });
  prisma.game.delete.mockResolvedValue({});
  prisma.gameRelease.findMany.mockResolvedValue([]);
  prisma.gameRelease.findUnique.mockResolvedValue({ id: "r1", gameSlug: "demo", title: "Release" });
  prisma.gameRelease.create.mockResolvedValue({ id: "r1", gameSlug: "demo", title: "Release" });
  prisma.gameRelease.update.mockResolvedValue({ id: "r1" });
  prisma.gameRelease.delete.mockResolvedValue({});
  prisma.pageStatic.upsert.mockResolvedValue({ id: "p1" });
  queue.addJob.mockResolvedValue("task1");
});

test("listGames returns rows", async () => {
  const r = res();
  await c.listGames({}, r);
  expect(r.body.games).toEqual([]);
});

test("createGame rejects duplicate and creates a new game", async () => {
  let r = res();
  await c.createGame(req({ slug: "demo", title: "Demo" }), r);
  expect(r.statusCode).toBe(200);
  expect(prisma.game.create).toHaveBeenCalled();

  prisma.game.findUnique.mockResolvedValueOnce({ id: "old" });
  r = res();
  await c.createGame(req({ slug: "demo", title: "Demo" }), r);
  expect(r.statusCode).toBe(409);
});

test("updateGame and deleteGame handle missing rows", async () => {
  prisma.game.update.mockRejectedValueOnce(new Error("P2025"));
  let r = res();
  await c.updateGame(req({ title: "New" }, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);

  prisma.game.findUnique.mockResolvedValueOnce({ id: "g1", slug: "demo", title: "Demo" });
  r = res();
  await c.deleteGame(req({}, { id: "g1" }), r);
  expect(r.body).toEqual({ ok: true });
});

test("createRelease stores a draft; publishRelease queues a job", async () => {
  let r = res();
  await c.createRelease(req({ gameSlug: "demo", title: "Release", body: "text" }), r);
  expect(prisma.gameRelease.create.mock.calls[0][0].data.published).toBe(false);

  r = res();
  await c.publishRelease(req({}, { id: "r1" }), r);
  expect(r.statusCode).toBe(202);
  expect(r.body.task_id).toBe("task1");
  expect(queue.addJob).toHaveBeenCalledWith("gameRelease", { releaseId: "r1" });
});

test("publishRelease returns 404 for missing release", async () => {
  prisma.gameRelease.findUnique.mockResolvedValueOnce(null);
  const r = res();
  await c.publishRelease(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);
});

test("listReleases and deleteRelease", async () => {
  let r = res();
  await c.listReleases({}, r);
  expect(r.body.releases).toEqual([]);

  r = res();
  await c.deleteRelease(req({}, { id: "r1" }), r);
  expect(prisma.gameRelease.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
  expect(r.body).toEqual({ ok: true });
});

test("upsertPage delegates to prisma.pageStatic.upsert", async () => {
  const r = res();
  await c.upsertPage(req({ site: "neobrain", slug: "about", title: "About", html: "<p>x</p>" }, { slug: "about" }), r);
  expect(prisma.pageStatic.upsert).toHaveBeenCalled();
  expect(r.body.ok).toBe(true);
});
