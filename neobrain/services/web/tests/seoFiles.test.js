jest.mock("../src/db", () => ({
  course: { findMany: jest.fn() },
  gameRelease: { findMany: jest.fn() },
  game: { findFirst: jest.fn(), findMany: jest.fn() },
}));
jest.mock("../src/config", () => ({
  baseUrl: "https://neobrain.site",
  gamesBaseUrl: "https://5mb2.ru",
}));
jest.mock("../src/helpArticles", () => ({ all: jest.fn(() => [{ slug: "faq", title: "FAQ", body: "<p>x</p>" }]) }));

const prisma = require("../src/db");
const c = require("../src/controllers/seoFilesController");

function res() {
  return {
    body: null,
    typeValue: null,
    type(t) { this.typeValue = t; return this; },
    send(body) { this.body = body; return this; },
    status(code) { this.code = code; return this; },
  };
}
const req = (isGamesHost = false) => ({ isGamesHost, protocol: "http", get: () => "evil.example" });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.course.findMany.mockResolvedValue([{ slug: "c1", updatedAt: new Date("2026-01-01"), lessons: [{ slug: "l1", createdAt: new Date("2026-01-02") }] }]);
  prisma.gameRelease.findMany.mockResolvedValue([
    { kind: "release", createdAt: new Date("2026-02-01") },
    { kind: "news", createdAt: new Date("2026-02-02") },
  ]);
  prisma.game.findFirst.mockResolvedValue({ updatedAt: new Date("2026-02-03") });
  prisma.game.findMany.mockResolvedValue([{ slug: "ocean-2048", updatedAt: new Date("2026-02-03") }]);
});

test("sitemap uses canonical neobrain base, not Host", async () => {
  const r = res();
  await c.sitemap(req(false), r);
  expect(r.body).toContain("https://neobrain.site/help/faq");
  expect(r.body).toContain("https://neobrain.site/neobrain/learn/c1");
  expect(r.body).not.toContain("evil.example");
  expect(r.typeValue).toContain("xml");
});

test("sitemap for games uses 5mb2 canonical base and slugs", async () => {
  prisma.gameRelease.findMany.mockResolvedValue([
    { kind: "release", createdAt: new Date("2026-02-01") },
    { kind: "news", createdAt: new Date("2026-02-02"), published: true, slug: "news-1", title: "News" },
  ]);
  const r = res();
  await c.sitemap(req(true), r);
  expect(r.body).toContain("https://5mb2.ru/games/game/ocean-2048");
  expect(r.body).toContain("https://5mb2.ru/games/blog/news-1");
});

test("sitemapIndex and robots use canonical URLs", async () => {
  let r = res();
  await c.sitemapIndex(req(false), r);
  expect(r.body).toContain("https://neobrain.site/sitemap.xml");

  r = res();
  await c.robots(req(false), r);
  expect(r.body).toContain("Sitemap: https://neobrain.site/sitemap.xml");
  expect(r.body).toContain("Disallow: /neobrain/cabinet");

  r = res();
  await c.robots(req(true), r);
  expect(r.body).toContain("Sitemap: https://5mb2.ru/sitemap.xml");
});

test("sitemap returns 500 when generation fails", async () => {
  prisma.course.findMany.mockRejectedValueOnce(new Error("db down"));
  const r = res();
  await c.sitemap(req(false), r);
  expect(r.code).toBe(500);
  expect(r.body).toContain("failed");
});
