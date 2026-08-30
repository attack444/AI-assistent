// =============================================================================
//  sitemap.xml и robots.txt — генерируются динамически из реальных роутов и
//  БД (игры, курсы), а не лежат статичным файлом, который тут же устареет.
//  Какой сайт отдавать — определяет isGamesHost(req) из app.js.
//
//  В карту НЕ включаем: страницы за логином (/cabinet, /projects, /seo,
//  /reports — requireAuth), API, админку — индексировать их нет смысла
//  (краулер туда всё равно не попадёт), а «пустые» урлы в sitemap — минус
//  для SEO, не плюс.
// =============================================================================
const prisma = require("../db");
const { slugify } = require("../utils/slugify");

function escapeXml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&apos;", '"': "&quot;",
  }[ch]));
}

function urlEntry(loc, { lastmod, changefreq = "weekly", priority = "0.5" } = {}) {
  return [
    "  <url>",
    `    <loc>${escapeXml(loc)}</loc>`,
    lastmod ? `    <lastmod>${new Date(lastmod).toISOString().slice(0, 10)}</lastmod>` : "",
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    "  </url>",
  ].filter(Boolean).join("\n");
}

async function neobrainUrls(base) {
  const entries = [
    urlEntry(`${base}/neobrain`, { changefreq: "daily", priority: "1.0" }),
    urlEntry(`${base}/neobrain/uslugi`, { changefreq: "weekly", priority: "0.9" }),
    urlEntry(`${base}/neobrain/seo-tools`, { changefreq: "weekly", priority: "0.85" }),
    urlEntry(`${base}/neobrain/guides/first-apk`, { changefreq: "monthly", priority: "0.7" }),
    urlEntry(`${base}/neobrain/plans`, { changefreq: "weekly", priority: "0.9" }),
    urlEntry(`${base}/neobrain/chat`, { changefreq: "monthly", priority: "0.6" }),
    urlEntry(`${base}/neobrain/learn`, { changefreq: "weekly", priority: "0.7" }),
    urlEntry(`${base}/neobrain/faq`, { changefreq: "monthly", priority: "0.6" }),
    urlEntry(`${base}/neobrain/login`, { changefreq: "yearly", priority: "0.3" }),
    urlEntry(`${base}/neobrain/oferta`, { changefreq: "yearly", priority: "0.2" }),
    urlEntry(`${base}/neobrain/privacy`, { changefreq: "yearly", priority: "0.2" }),
    urlEntry(`${base}/neobrain/refund`, { changefreq: "yearly", priority: "0.2" }),
  ];
  const courses = await prisma.course.findMany({
    where: { published: true },
    select: { slug: true, updatedAt: true, lessons: { select: { slug: true, createdAt: true } } },
  });
  for (const c of courses) {
    entries.push(urlEntry(`${base}/neobrain/learn/${c.slug}`, { lastmod: c.updatedAt, changefreq: "monthly", priority: "0.6" }));
    for (const l of c.lessons) {
      entries.push(urlEntry(`${base}/neobrain/learn/${c.slug}/${l.slug}`, { lastmod: l.createdAt, changefreq: "monthly", priority: "0.5" }));
    }
  }
  return entries;
}

async function gamesUrls(base) {
  // Внимание: сама студия внутри всегда линкует через префикс /games/* (см.
  // head.ejs, catalog.ejs) — ДАЖЕ на боевом домене 5mb2.ru, где отдельного
  // host-based роута без префикса нет нигде, кроме корня "/" (см. app.js).
  // Т.е. https://5mb2.ru/catalog реально отдаёт 404 — рабочий адрес только
  // https://5mb2.ru/games/catalog. Раньше карта сайта генерировала как раз
  // нерабочие ссылки без префикса.
  //
  // lastmod статичных разделов делаем «живым»: берём самую свежую дату
  // обновления из БД (игра/релиз/патч/новость), чтобы краулеры видели, что
  // раздел обновляется, и переобходили его чаще. Волна 6.
  // У модели GameRelease нет updatedAt — только createdAt (см. schema.prisma),
  // поэтому для lastmod берём самую свежую дату создания релиза/патча/новости.
  const releases = await prisma.gameRelease.findMany({ select: { kind: true, createdAt: true } });
  const maxByKind = {};
  for (const r of releases) {
    const t = r.createdAt.getTime();
    if (t > (maxByKind[r.kind] || 0)) maxByKind[r.kind] = t;
  }
  const maxKind = (...kinds) => (kinds.length ? new Date(Math.max(...kinds.map((k) => maxByKind[k] || 0))) : undefined);
  const lastGameRow = await prisma.game.findFirst({ orderBy: { updatedAt: "desc" }, select: { updatedAt: true } });
  const lastGame = lastGameRow?.updatedAt;
  const latestOverall = [lastGame, maxKind("release", "patch", "news")].filter(Boolean).sort((a, b) => b - a)[0];

  const entries = [
    urlEntry(`${base}/`, { lastmod: latestOverall, changefreq: "daily", priority: "1.0" }),
    urlEntry(`${base}/games/catalog`, { lastmod: lastGame, changefreq: "weekly", priority: "0.9" }),
    urlEntry(`${base}/games/releases`, { lastmod: maxKind("release", "patch"), changefreq: "weekly", priority: "0.7" }),
    urlEntry(`${base}/games/blog`, { lastmod: maxKind("news"), changefreq: "weekly", priority: "0.7" }),
    urlEntry(`${base}/games/updates`, { lastmod: maxKind("release", "patch", "news"), changefreq: "weekly", priority: "0.6" }),
    urlEntry(`${base}/games/assets`, { lastmod: lastGame, changefreq: "monthly", priority: "0.5" }),
    urlEntry(`${base}/games/about`, { lastmod: lastGame, changefreq: "monthly", priority: "0.6" }),
  ];
  const gamesList = await prisma.game.findMany({ select: { slug: true, updatedAt: true } });
  for (const g of gamesList) {
    entries.push(urlEntry(`${base}/games/game/${g.slug}`, { lastmod: g.updatedAt, changefreq: "monthly", priority: "0.7" }));
  }
  // Отдельные страницы статей блога (Волна 7). У старых записей может не быть
  // slug в БД — тогда вычисляем его транслитом из заголовка (тот же алгоритм,
  // что в gamesController.articles / worker при публикации).
  const newsList = await prisma.gameRelease.findMany({
    where: { published: true, kind: "news" },
    select: { slug: true, title: true, publishedAt: true },
  });
  for (const n of newsList) {
    const s = n.slug || slugify(n.title);
    entries.push(urlEntry(`${base}/games/blog/${s}`, { lastmod: n.publishedAt, changefreq: "monthly", priority: "0.6" }));
  }
  return entries;
}

async function sitemap(req, res) {
  const base = `${req.protocol}://${req.get("host")}`;
  try {
    const entries = req.isGamesHost ? await gamesUrls(base) : await neobrainUrls(base);
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      entries.join("\n") +
      `\n</urlset>\n`;
    res.type("application/xml").send(xml);
  } catch (err) {
    console.error("[sitemap] ошибка генерации:", err.message);
    res.status(500).type("text/plain").send("sitemap generation failed");
  }
}

function robots(req, res) {
  const base = `${req.protocol}://${req.get("host")}`;
  const lines = req.isGamesHost
    ? [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        "",
        `Sitemap: ${base}/sitemap.xml`,
      ]
    : [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        "Disallow: /neobrain/cabinet",
        "Disallow: /neobrain/projects",
        "Disallow: /neobrain/seo",
        "Disallow: /neobrain/reports",
        "Disallow: /neobrain/admin",
        "Disallow: /console",
        "Disallow: /admin",
        "Disallow: /ide",
        "",
        `Sitemap: ${base}/sitemap.xml`,
      ];
  res.type("text/plain").send(lines.join("\n") + "\n");
}

module.exports = { sitemap, robots };
