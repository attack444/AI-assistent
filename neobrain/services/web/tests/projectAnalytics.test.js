jest.mock("../src/db", () => ({
  project: { findUnique: jest.fn(), findFirst: jest.fn() },
  projectVisit: { upsert: jest.fn(), findMany: jest.fn() },
}));
jest.mock("../src/redis", () => ({
  sadd: jest.fn(),
  expire: jest.fn(),
  hincrby: jest.fn(),
  scard: jest.fn(),
  hgetall: jest.fn(),
}));

const prisma = require("../src/db");
const redis = require("../src/redis");
const c = require("../src/controllers/projectAnalyticsController");

const PID = "11111111-1111-4111-8111-111111111111";
function res() {
  return {
    statusCode: 200,
    body: null,
    ended: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { this.ended = true; return this; },
  };
}
function req(body = {}, headers = {}) {
  return {
    body,
    query: {},
    params: {},
    get(name) { return headers[name.toLowerCase()] || headers[name] || ""; },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.project.findUnique.mockResolvedValue({ id: PID, published: true, slug: "demo", domain: null });
  prisma.projectVisit.upsert.mockResolvedValue({});
  prisma.projectVisit.findMany.mockResolvedValue([]);
  redis.scard.mockResolvedValue(0);
  redis.hgetall.mockResolvedValue({});
});

test("track silently ignores invalid payload", async () => {
  const r = res();
  await c.track(req({ projectId: "bad" }), r);
  expect(r.ended).toBe(true);
  expect(prisma.projectVisit.upsert).not.toHaveBeenCalled();
});

test("track ignores unpublished project", async () => {
  prisma.project.findUnique.mockResolvedValue({ id: PID, published: false });
  const r = res();
  await c.track(req({ projectId: PID }, { origin: "https://demo.neobrain.site" }), r);
  expect(r.ended).toBe(true);
  expect(prisma.projectVisit.upsert).not.toHaveBeenCalled();
});

test("track rejects foreign origin and missing origin", async () => {
  let r = res();
  await c.track(req({ projectId: PID }, { origin: "https://evil.example" }), r);
  expect(r.ended).toBe(true);
  r = res();
  await c.track(req({ projectId: PID }), r);
  expect(r.ended).toBe(true);
  expect(prisma.projectVisit.upsert).not.toHaveBeenCalled();
});

test("track increments pageviews and Redis sets for allowed origin", async () => {
  const r = res();
  await c.track(req(
    { projectId: PID, path: "/pricing", sessionId: "s1", referrer: "https://www.google.com/search" },
    { origin: "https://demo.neobrain.site" }
  ), r);
  expect(prisma.projectVisit.upsert).toHaveBeenCalled();
  expect(redis.sadd).toHaveBeenCalled();
  expect(redis.hincrby).toHaveBeenCalledWith(expect.stringContaining("pv:p:"), "/pricing", 1);
  expect(redis.hincrby).toHaveBeenCalledWith(expect.stringContaining("pv:s:"), "google.com", 1);
  expect(r.ended).toBe(true);
});

test("getStats returns a zero-filled series and totals", async () => {
  const data = await c.getStats(PID, 3);
  expect(data.days).toBe(3);
  expect(data.series).toHaveLength(3);
  expect(data.totals).toEqual({ pageviews: 0, visitors: 0 });
});

test("stats checks project ownership", async () => {
  prisma.project.findFirst.mockResolvedValue(null);
  const r = res();
  await c.stats({ params: { id: PID }, projectOwnerId: "u1", query: {} }, r);
  expect(r.statusCode).toBe(404);
});
