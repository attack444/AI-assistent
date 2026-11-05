jest.mock("../src/db", () => ({
  game: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), groupBy: jest.fn() },
  gameRelease: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
  course: { findMany: jest.fn(), findUnique: jest.fn() },
  $queryRaw: jest.fn(),
}));

const prisma = require("../src/db");
const c = require("../src/controllers/gamesController");

beforeEach(() => {
  jest.clearAllMocks();
  prisma.game.findMany.mockResolvedValue([{ slug: "a" }]);
  prisma.game.findUnique.mockResolvedValue({ slug: "a", title: "A" });
  prisma.game.findFirst.mockResolvedValue({ slug: "a", title: "A" });
  prisma.gameRelease.findMany.mockResolvedValue([]);
  prisma.gameRelease.findFirst.mockResolvedValue(null);
  prisma.gameRelease.findUnique.mockResolvedValue(null);
  prisma.course.findMany.mockResolvedValue([]);
  prisma.course.findUnique.mockResolvedValue(null);
  prisma.$queryRaw.mockResolvedValue([{ count: 1 }]);
  prisma.game.groupBy.mockResolvedValue([{ status: "released", _count: { _all: 1 } }]);
});

test("catalog/featured/feed/byKind delegate to prisma", async () => {
  expect(await c.catalog()).toHaveLength(1);
  expect(await c.featured()).toHaveLength(1);
  expect(await c.feed()).toEqual([]);
  expect(await c.byKind("release")).toEqual([]);
  expect(prisma.gameRelease.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { published: true, kind: "release" } }));
});

test("articleBySlug matches explicit slug and slugified old title", async () => {
  prisma.gameRelease.findMany.mockResolvedValueOnce([{ slug: "news-1", title: "News" }]);
  expect((await c.articleBySlug("news-1"))?.slug).toBe("news-1");

  prisma.gameRelease.findMany.mockResolvedValueOnce([{ slug: null, title: "Привет Мир" }]);
  expect((await c.articleBySlug("privet-mir"))?.title).toBe("Привет Мир");
  expect(await c.articleBySlug("none")).toBeNull();
});

test("articles adds slug and linked course title", async () => {
  prisma.gameRelease.findMany.mockResolvedValueOnce([{ title: "News", linkTo: "web" }]);
  prisma.course.findMany.mockResolvedValueOnce([{ slug: "web", title: "Web" }]);
  const list = await c.articles();
  expect(list[0]).toMatchObject({ slug: "news", linkCourseTitle: "Web" });
});

test("articleContext resolves linked course and related game", async () => {
  prisma.course.findUnique.mockResolvedValueOnce({ slug: "web", title: "Web" });
  const ctx = await c.articleContext({ linkTo: "web", gameSlug: "a" });
  expect(ctx.linkedCourse.title).toBe("Web");
  expect(ctx.relatedGame.slug).toBe("a");
});

test("gamePage/staticPage/released/stats", async () => {
  expect((await c.gamePage("a")).game).toMatchObject({ slug: "a" });
  prisma.gameRelease.findMany.mockResolvedValueOnce([]);
  expect(await c.released()).toBeDefined();
  prisma.game.findMany.mockResolvedValueOnce([{ slug: "a" }]);
  expect(await c.stats()).toBeDefined();
});

test("leaderboardFor returns empty list for unsupported game", async () => {
  expect(await c.leaderboardFor("other", 5)).toBeNull();
});
