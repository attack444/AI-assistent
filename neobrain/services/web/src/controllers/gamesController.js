// =============================================================================
//  Контент студии игр 5mb2 (CMS-подход): игры, релизы/патчи/новости и
//  статические страницы берутся из БД. Добавить игру/релиз = запись в БД
//  через админ-CMS, код не меняется.
// =============================================================================
const prisma = require("../db");
const { slugify } = require("../utils/slugify");

// Каталог всех игр (для страницы /games/catalog и главной).
async function catalog() {
  return prisma.game.findMany({ orderBy: [{ featured: "desc" }, { createdAt: "desc" }] });
}

// Только избранные игры (для блока на главной).
// limit=10 по умолчанию: если появится 5-я игра — не надо менять код.
async function featured(limit = 10) {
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

// Волна 7: отдельная страница статьи. Ищем по slug; если slug не задан у
// старой записи — сопоставляем по транслиту заголовка (см. worker/slugify),
// чтобы старые новости тоже получили адрес без ручной правки БД.
async function articleBySlug(slug) {
  const wanted = String(slug || "").trim().toLowerCase();
  const rows = await prisma.gameRelease.findMany({
    where: { published: true },
    orderBy: { publishedAt: "desc" },
    take: 200,
  });
  const hit =
    rows.find((r) => r.slug && r.slug.toLowerCase() === wanted) ||
    rows.find((r) => !r.slug && slugify(r.title) === wanted);
  return hit || null;
}

// Волна 7: список опубликованных новостей для ленты блога + перелинковка.
async function articles(limit = 50) {
  const news = await prisma.gameRelease.findMany({
    where: { published: true, kind: "news" },
    orderBy: { publishedAt: "desc" },
    take: limit,
  });
  // linkTo — slug курса NeoBrain Learn. Подтягиваем название курса, чтобы
  // в карточке показать человеческую ссылку, а не "capacitor".
  const linked = news.filter((n) => n.linkTo);
  let courses = new Map();
  if (linked.length) {
    const slugs = [...new Set(linked.map((n) => n.linkTo))];
    const rows = await prisma.course.findMany({ where: { slug: { in: slugs } }, select: { slug: true, title: true } });
    courses = new Map(rows.map((c) => [c.slug, c.title]));
  }
  return news.map((n) => ({
    ...n,
    slug: n.slug || slugify(n.title), // для старых записей без slug
    linkCourseTitle: n.linkTo ? courses.get(n.linkTo) || null : null,
  }));
}

// Волна 7: окружение для страницы статьи — связанный курс (если linkTo задан)
// и связанная игра (по gameSlug). Раньше это делалось прямо в роуте; переносим
// в контроллер, чтобы роутер не зависел от prisma напрямую.
async function articleContext(article) {
  let linkedCourse = null;
  if (article.linkTo) {
    linkedCourse = await prisma.course.findUnique({
      where: { slug: article.linkTo },
      select: { slug: true, title: true, description: true },
    });
  }
  const relatedGame = await prisma.game.findUnique({
    where: { slug: article.gameSlug },
    select: { slug: true, title: true, coverUrl: true },
  });
  return { linkedCourse, relatedGame };
}


// Игры, у которых есть живой лидерборд (совпадает с GAME_SLUGS в
// leaderboardController — web-фоллбэк из игры шлёт сюда же, см. leaderboard-web.js).
const LEADERBOARD_GAME_SLUGS = new Set(["ocean-2048", "pixel-quest"]);

// Топ игроков для страницы игры. Возвращает { entries, totalPlayers } или null.
async function leaderboardFor(slug, limit = 5) {
  if (!LEADERBOARD_GAME_SLUGS.has(slug)) return null;
  const [entries, totalPlayers] = await Promise.all([
    prisma.gameScore.findMany({
      where: { gameSlug: slug },
      orderBy: [{ score: "desc" }, { updatedAt: "asc" }],
      take: limit,
      select: { playerName: true, score: true, level: true },
    }),
    prisma.gameScore.count({ where: { gameSlug: slug } }),
  ]);
  return { entries, totalPlayers };
}

// Страница игры: сама игра (из каталога) + её лента релизов/патчей.
async function gamePage(slug) {
  const [game, releases, leaderboard] = await Promise.all([
    prisma.game.findUnique({ where: { slug } }),
    prisma.gameRelease.findMany({
      where: { published: true, gameSlug: slug },
      orderBy: { publishedAt: "desc" },
    }),
    leaderboardFor(slug, 5),
  ]);
  return { game, releases, leaderboard };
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

// Сводка по каталогу для главной — честное социальное доказательство
// (числа берутся из БД, а не выдумываются). Волна 5.
async function stats() {
  const groups = await prisma.game.groupBy({ by: ["status"], _count: { _all: true } });
  const map = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  return {
    total: groups.reduce((s, g) => s + g._count._all, 0),
    released: map.released || 0,
    dev: map.dev || 0,
    soon: map.soon || 0,
  };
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

module.exports = { catalog, featured, feed, byKind, gamePage, staticPage, released, recentUpdates, stats, articleBySlug, articles, articleContext, leaderboardFor, LEADERBOARD_GAME_SLUGS };
