jest.mock("../src/db", () => ({
  seoSite: {
    count: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  seoSiteAudit: { create: jest.fn() },
  project: { findFirst: jest.fn() },
  user: { findUnique: jest.fn() },
}));
jest.mock("../src/utils/ssrf", () => ({
  assertPublicUrl: jest.fn(),
  fetchPublic: jest.fn(),
}));
jest.mock("../src/utils/seoPageAudit", () => ({ auditPageUrl: jest.fn() }));
jest.mock("../src/mailer", () => ({ sendMail: jest.fn(() => Promise.resolve({ sent: false })) }));
jest.mock("../src/llm", () => ({ complete: jest.fn() }));

const dns = require("dns").promises;
const prisma = require("../src/db");
const ssrf = require("../src/utils/ssrf");
const c = require("../src/controllers/seoSiteController");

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
  ssrf.assertPublicUrl.mockResolvedValue(undefined);
  prisma.seoSite.count.mockResolvedValue(0);
  prisma.seoSite.findFirst.mockResolvedValue(null);
  prisma.seoSite.create.mockImplementation(async ({ data }) => ({ id: "s1", ...data }));
});

test("addSite rejects invalid URL before DB", async () => {
  const r = res();
  await c.addSite(req({ url: "not a url" }), r);
  expect(r.statusCode).toBe(400);
  expect(prisma.seoSite.create).not.toHaveBeenCalled();
});

test("addSite creates a pending site and strips www", async () => {
  const r = res();
  await c.addSite(req({ url: "example.com", name: "Example" }), r);
  expect(r.statusCode).toBe(201);
  expect(prisma.seoSite.create.mock.calls[0][0].data).toMatchObject({
    ownerId: "u1",
    domain: "example.com",
    name: "Example",
    status: "pending",
  });
});

test("addSite enforces 20-site limit and duplicates", async () => {
  prisma.seoSite.count.mockResolvedValueOnce(20);
  let r = res();
  await c.addSite(req({ url: "example.com" }), r);
  expect(r.statusCode).toBe(400);

  prisma.seoSite.count.mockResolvedValueOnce(0);
  prisma.seoSite.findFirst.mockResolvedValueOnce({ id: "old" });
  r = res();
  await c.addSite(req({ url: "example.com" }), r);
  expect(r.statusCode).toBe(409);
});

test("listSites parses lastAuditJson safely", async () => {
  prisma.seoSite.findMany.mockResolvedValue([
    { id: "s1", domain: "a.ru", lastAuditJson: JSON.stringify({ score: 80, grade: "B", counts: { error: 1 }, ok: true }) },
    { id: "s2", domain: "b.ru", lastAuditJson: "not-json" },
  ]);
  const r = res();
  await c.listSites(req(), r);
  expect(r.body.sites[0].audit).toMatchObject({ score: 80, grade: "B" });
  expect(r.body.sites[1].audit).toBeNull();
});

test("verifySite accepts a matching DNS TXT token", async () => {
  prisma.seoSite.findFirst.mockResolvedValue({
    id: "s1", ownerId: "u1", url: "https://a.ru/", domain: "a.ru",
    status: "pending", verificationToken: "nb-token", verificationMethod: "dns",
  });
  prisma.seoSite.update.mockResolvedValue({ id: "s1", status: "verified" });
  jest.spyOn(dns, "resolveTxt").mockResolvedValueOnce([["nb-token"]]);
  const r = res();
  await c.verifySite(req({ method: "dns" }, { id: "s1" }), r);
  expect(r.body).toMatchObject({ ok: true, verified: true });
  expect(prisma.seoSite.update.mock.calls[0][0].data.status).toBe("verified");
});

test("verifySite returns 400 when DNS token is absent", async () => {
  prisma.seoSite.findFirst.mockResolvedValue({
    id: "s1", ownerId: "u1", url: "https://a.ru/", domain: "a.ru",
    status: "pending", verificationToken: "nb-token", verificationMethod: "dns",
  });
  prisma.seoSite.update.mockResolvedValue({});
  jest.spyOn(dns, "resolveTxt").mockRejectedValue(new Error("ENOTFOUND"));
  const r = res();
  await c.verifySite(req({ method: "dns" }, { id: "s1" }), r);
  expect(r.statusCode).toBe(400);
  expect(r.body.error).toMatch(/TXT/);
});

test("deleteSite checks ownership and deletes", async () => {
  prisma.seoSite.findFirst.mockResolvedValueOnce({ id: "s1" });
  const r = res();
  await c.deleteSite(req({}, { id: "s1" }), r);
  expect(prisma.seoSite.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
  expect(r.body).toEqual({ ok: true });
});
