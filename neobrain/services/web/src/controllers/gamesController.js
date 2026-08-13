// =============================================================================
//  Контент студии игр 5mb2 (CMS-подход): игры, релизы/патчи/новости и
//  статические страницы берутся из БД. Добавить игру/релиз = запись в БД
//  через админ-CMS, код не меняется.
// =============================================================================
const prisma = require("../db");

// Каталог всех игр (для страницы /games/catalog и главной).
async function catalog() {
  return prisma.game.findMany({ orderBy: [{ featured: "desc" }, { createdAt: "desc" }] });
}

// Только избранные игры (для блока на главной).
async function featured(limit = 3) {
  return prisma.game.findMany({ where: { featured: true }, orderBy: { createdAt: "desc" }, take: limit });
}

// Лента свежих опубликованных записей (анонсы/релизы/патчи/новости).
async function feed(limit = 20) {
  return prisma.gameRelease.findMany({
    where: { published: true },
    orderBy: { publishedAt: "desc" },
    take: limit,
  });
}

// Записи одного типа (release / patch / news) — для отдельных страниц.
async function byKind(kind, limit = 50) {
  return prisma.gameRelease.findMany({
    where: { published: true, kind },
    orderBy: { publishedAt: "desc" },
    take: limit,
  });
}

// Страница игры: сама игра (из каталога) + её лента релизов/патчей.
async function gamePage(slug) {
  const [game, releases] = await Promise.all([
    prisma.game.findUnique({ where: { slug } }),
    prisma.gameRelease.findMany({
      where: { published: true, gameSlug: slug },
      orderBy: { publishedAt: "desc" },
    }),
  ]);
  return { game, releases };
}

// Статическая страница студии (напр. «О студии»): site='games'.
async function staticPage(slug) {
  return prisma.pageStatic.findUnique({ where: { site_slug: { site: "games", slug } } });
}

// Вышедшие игры — для страницы /games/assets (продажа исходников/ассетов
// имеет смысл только для того, что реально доделано и опубликовано).
async function released() {
  return prisma.game.findMany({ where: { status: "released" }, orderBy: { createdAt: "desc" } });
}

// Последние обновления по ВСЕМ играм — для колокольчика уведомлений в шапке
// (см. head.ejs/common.js). Джойним название игры, т.к. в GameRelease
// хранится только gameSlug.
async function recentUpdates(limit = 10) {
  const releases = await prisma.gameRelease.findMany({
    where: { published: true },
    orderBy: { publishedAt: "desc" },
    take: limit,
  });
  if (!releases.length) return [];
  const slugs = [...new Set(releases.map((r) => r.gameSlug))];
  const gamesList = await prisma.game.findMany({ where: { slug: { in: slugs } }, select: { slug: true, title: true } });
  const titleBySlug = new Map(gamesList.map((g) => [g.slug, g.title]));
  return releases.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    gameSlug: r.gameSlug,
    gameTitle: titleBySlug.get(r.gameSlug) || r.gameSlug,
    publishedAt: r.publishedAt,
  }));
}

module.exports = { catalog, featured, feed, byKind, gamePage, staticPage, released, recentUpdates };
