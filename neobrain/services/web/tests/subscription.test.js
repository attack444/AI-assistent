jest.mock("../src/db", () => ({
  subscription: { findUnique: jest.fn(), upsert: jest.fn(), findFirst: jest.fn() },
  user: { findFirst: jest.fn() },
  payment: { create: jest.fn() },
}));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn(() => Promise.resolve()) }));

const prisma = require("../src/db");
const c = require("../src/controllers/subscriptionController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.subscription.findUnique.mockResolvedValue(null);
  prisma.subscription.upsert.mockImplementation(async ({ create, update }) => ({ id: "s1", ...(create || update) }));
  prisma.subscription.findFirst.mockResolvedValue(null);
  prisma.user.findFirst.mockResolvedValue({ id: "u1", email: "u@example.com", displayName: "U" });
  prisma.payment.create.mockResolvedValue({ id: "p1" });
});

test("myStatus returns subscription or free fallback", async () => {
  let r = res();
  await c.myStatus({ user: { id: "u1" } }, r);
  expect(r.body.subscription.plan).toBe("free");

  prisma.subscription.findUnique.mockResolvedValueOnce({ plan: "pro", status: "active" });
  r = res();
  await c.myStatus({ user: { id: "u1" } }, r);
  expect(r.body.subscription.plan).toBe("pro");
});

test("activate handles free and extends an active paid plan", async () => {
  const free = await c.activate("u1", "free");
  expect(free.plan).toBe("free");

  const current = new Date(Date.now() + 5 * 86400000);
  prisma.subscription.findUnique.mockResolvedValueOnce({ id: "s1", status: "active", expiresAt: current, startedAt: new Date() });
  const paid = await c.activate("u1", "pro", 30);
  expect(paid.plan).toBe("pro");
  expect(new Date(paid.expiresAt).getTime()).toBeGreaterThan(current.getTime() + 29 * 86400000);
});

test("grant returns 404/creates subscription and manual payment", async () => {
  prisma.user.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.grant({ body: { email: "x@y.ru", plan: "pro" } }, r);
  expect(r.statusCode).toBe(404);

  r = res();
  await c.grant({ body: { email: "u@example.com", plan: "pro" } }, r);
  expect(r.body.ok).toBe(true);
  expect(prisma.payment.create).toHaveBeenCalled();
});

test("isActive and getActivePlan inspect expiration", async () => {
  prisma.subscription.findUnique.mockResolvedValueOnce({ plan: "pro", status: "active", expiresAt: new Date(Date.now() + 86400000) });
  expect(await c.isActive("u1")).toBe(true);
  prisma.subscription.findUnique.mockResolvedValueOnce({ plan: "pro", status: "active", expiresAt: new Date(Date.now() + 86400000) });
  expect(await c.getActivePlan("u1")).toBe("pro");

  prisma.subscription.findUnique.mockResolvedValueOnce({ plan: "pro", status: "active", expiresAt: new Date(Date.now() - 86400000) });
  expect(await c.isActive("u1")).toBe(false);
});
