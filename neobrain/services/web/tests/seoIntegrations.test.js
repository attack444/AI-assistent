jest.mock("../src/db", () => ({
  seoSite: { findFirst: jest.fn() },
  seoSiteConnection: { findMany: jest.fn() },
}));
jest.mock("../src/seoOAuth", () => ({
  configured: jest.fn(() => true),
  start: jest.fn(),
  consumeState: jest.fn(),
  exchange: jest.fn(),
  save: jest.fn(),
  syncGoogle: jest.fn(),
  syncYandex: jest.fn(),
}));

const prisma = require("../src/db");
const oauth = require("../src/seoOAuth");
const c = require("../src/controllers/seoIntegrationsController");

function res() {
  return {
    statusCode: 200,
    body: null,
    redirectTo: null,
    sent: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    send(body) { this.sent = body; return this; },
    redirect(url) { this.redirectTo = url; return this; },
  };
}
const req = (params = {}, query = {}) => ({ params, query, user: { id: "u1" } });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.seoSite.findFirst.mockResolvedValue({ id: "s1", status: "verified", domain: "a.ru" });
  prisma.seoSiteConnection.findMany.mockResolvedValue([{ provider: "google" }]);
  oauth.configured.mockReturnValue(true);
  oauth.start.mockResolvedValue("https://oauth.example/1");
  oauth.consumeState.mockResolvedValue({ provider: "google", siteId: "s1" });
  oauth.exchange.mockResolvedValue({ access_token: "t" });
  oauth.save.mockResolvedValue();
  oauth.syncGoogle.mockResolvedValue({ rows: 1 });
  oauth.syncYandex.mockResolvedValue({ rows: 2 });
});

test("status returns providers and connections", async () => {
  const r = res();
  await c.status(req({ id: "s1" }), r);
  expect(r.body.providers.google.connected).toBe(true);
  expect(r.body.connections).toHaveLength(1);
});

test("start requires verified site and starts OAuth", async () => {
  prisma.seoSite.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.start(req({ id: "s1", provider: "google" }), r);
  expect(r.statusCode).toBe(404);

  prisma.seoSite.findFirst.mockResolvedValueOnce({ id: "s1", status: "pending" });
  r = res();
  await c.start(req({ id: "s1", provider: "google" }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await c.start(req({ id: "s1", provider: "google" }), r);
  expect(r.body.url).toContain("oauth");
});

test("callback validates state/code and redirects", async () => {
  let r = res();
  await c.callback(req({ provider: "google" }, { state: "bad" }), r);
  expect(r.statusCode).toBe(400);

  oauth.consumeState.mockResolvedValueOnce({ provider: "yandex", siteId: "s1" });
  r = res();
  await c.callback(req({ provider: "google" }, { state: "s" }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await c.callback(req({ provider: "google" }, { state: "s", code: "c" }), r);
  expect(r.redirectTo).toContain("connected=google");
});

test("sync dispatches providers and handles unknown", async () => {
  let r = res();
  await c.sync(req({ id: "s1", provider: "google" }), r);
  expect(r.body.data.rows).toBe(1);

  r = res();
  await c.sync(req({ id: "s1", provider: "unknown" }), r);
  expect(r.statusCode).toBe(400);

  oauth.syncYandex.mockRejectedValueOnce(new Error("provider"));
  r = res();
  await c.sync(req({ id: "s1", provider: "yandex" }), r);
  expect(r.statusCode).toBe(502);
});
