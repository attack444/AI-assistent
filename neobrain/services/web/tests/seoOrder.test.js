jest.mock("../src/db", () => ({
  seoSite: { findFirst: jest.fn(), update: jest.fn() },
  seoOrder: { create: jest.fn(), update: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
  user: { updateMany: jest.fn(), update: jest.fn() },
  project: { findFirst: jest.fn() },
}));
jest.mock("../src/seoPricing", () => ({ quote: jest.fn() }));
jest.mock("../src/queue", () => ({ addJob: jest.fn(), getJobStatus: jest.fn() }));
jest.mock("../src/controllers/seoSiteController", () => ({ generateContentForSite: jest.fn() }));
jest.mock("../src/seoServices", () => ({ bySlug: jest.fn() }));
jest.mock("../src/seoSafeOptimizer", () => ({ apply: jest.fn() }));

const prisma = require("../src/db");
const pricing = require("../src/seoPricing");
const queue = require("../src/queue");
const services = require("../src/seoServices");
const c = require("../src/controllers/seoOrderController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}) => ({ body, params, user: { id: "u1" } });

beforeEach(() => {
  jest.clearAllMocks();
  services.bySlug.mockReturnValue({ slug: "audit" });
  prisma.seoSite.findFirst.mockResolvedValue({ id: "s1", status: "verified", url: "https://a.ru", projectId: null });
  pricing.quote.mockResolvedValue({ priceRub: 100 });
  prisma.user.updateMany.mockResolvedValue({ count: 1 });
  prisma.seoOrder.create.mockResolvedValue({ id: "o1" });
  prisma.seoOrder.update.mockResolvedValue({ id: "o1", status: "queued" });
  prisma.seoOrder.findMany.mockResolvedValue([]);
  prisma.seoOrder.findFirst.mockResolvedValue(null);
  queue.addJob.mockResolvedValue("task1");
  queue.getJobStatus.mockResolvedValue({ state: "completed", result: { score: 1 } });
});

test("create validates service, site and balance", async () => {
  services.bySlug.mockReturnValueOnce(null);
  let r = res();
  await c.create(req({ service: "bad", siteId: "s1" }), r);
  expect(r.statusCode).toBe(400);

  services.bySlug.mockReturnValueOnce({ slug: "content" });
  r = res();
  await c.create(req({ service: "content", siteId: "s1" }), r);
  expect(r.statusCode).toBe(400);

  prisma.seoSite.findFirst.mockResolvedValueOnce(null);
  r = res();
  await c.create(req({ service: "audit", siteId: "s1" }), r);
  expect(r.statusCode).toBe(404);

  prisma.seoSite.findFirst.mockResolvedValueOnce({ id: "s1", status: "pending" });
  r = res();
  await c.create(req({ service: "audit", siteId: "s1" }), r);
  expect(r.statusCode).toBe(400);

  prisma.user.updateMany.mockResolvedValueOnce({ count: 0 });
  r = res();
  await c.create(req({ service: "audit", siteId: "s1" }), r);
  expect(r.statusCode).toBe(402);
});

test("create queues an audit order", async () => {
  const r = res();
  await c.create(req({ service: "audit", siteId: "s1" }), r);
  expect(r.statusCode).toBe(201);
  expect(r.body.taskId).toBe("task1");
  expect(queue.addJob).toHaveBeenCalledWith("seoAudit", expect.objectContaining({ urls: ["https://a.ru"] }));
});

test("list and get return user's orders", async () => {
  prisma.seoOrder.findMany.mockResolvedValueOnce([{ id: "o1" }]);
  let r = res();
  await c.list(req(), r);
  expect(r.body.orders).toHaveLength(1);

  prisma.seoOrder.findFirst.mockResolvedValueOnce({ id: "o1", userId: "u1" });
  r = res();
  await c.get(req({}, { id: "o1" }), r);
  expect(r.body.order.id).toBe("o1");

  prisma.seoOrder.findFirst.mockResolvedValueOnce(null);
  r = res();
  await c.get(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);
});
