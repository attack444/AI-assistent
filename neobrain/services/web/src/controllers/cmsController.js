// =============================================================================
//  АДМИН-CMS студии: добавлять игры, релизы/патчи/новости и статические
//  страницы БЕЗ правки кода. Доступ — только роль admin (см. routes/admin.js).
//
//  Ключевая идея: публикация релиза идёт через очередь game-release (worker),
//  как и просили — API кладёт задачу и возвращает task_id, worker публикует.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const audit = require("../utils/audit");
const { addJob } = require("../queue");
const llm = require("../llm");

// Обложка/билд игры — это либо внешняя ссылка (https://...), либо файл,
// загруженный через /api/admin/upload (возвращает СВОЙ ОТНОСИТЕЛЬНЫЙ путь
// /uploads/<file>, см. uploadController.js). Чистый z.string().url() совсем
// не пропускал такие пути — сохранить только что созданную игру с
// загруженной обложкой (или просто повторно сохранить существующую при
// редактировании) было невозможно.
const urlOrUploadPath = z.string().refine(
  (v) => /^https?:\/\//.test(v) || v.startsWith("/"),
  "должен быть URL (https://...) или путь загруженного файла, начинающийся с /"
);

// -------------------- Игры --------------------
const gameSchema = z.object({
  slug: z.string().min(1).max(60).regex(/^[a-z0-9-]+$/, "slug: только a-z, 0-9, дефис"),
  title: z.string().min(1).max(120),
  tagline: z.string().max(160).optional(),
  description: z.string().max(20000).optional(),
  coverUrl: urlOrUploadPath.optional(),
  playUrl: urlOrUploadPath.optional(),
  status: z.enum(["soon", "dev", "released"]).default("dev"),
  featured: z.boolean().optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "accent: hex-цвет #RRGGBB").optional(),
});

async function listGames(_req, res) {
  res.json({ games: await prisma.game.findMany({ orderBy: { createdAt: "desc" } }) });
}

async function createGame(req, res) {
  const data = req.body;
  const exists = await prisma.game.findUnique({ where: { slug: data.slug } });
  if (exists) return res.status(409).json({ error: "игра с таким slug уже есть" });
  const game = await prisma.game.create({ data });
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "game_created",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: game.id, slug: game.slug, title: game.title },
  });
  res.json({ ok: true, game });
}

// Полное редактирование карточки игры (не только быстрые флаги ниже) —
// раньше это было невозможно вообще: только создание, без правки/удаления.
const gameUpdateSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  tagline: z.string().max(160).optional().nullable(),
  description: z.string().max(20000).optional().nullable(),
  coverUrl: urlOrUploadPath.optional().nullable(),
  playUrl: urlOrUploadPath.optional().nullable(),
  status: z.enum(["soon", "dev", "released"]).optional(),
  featured: z.boolean().optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "accent: hex-цвет #RRGGBB").optional().nullable(),
});
// Быстрое переключение флагов (опубликовать/в избранное/статус) — оставлено
// для обратной совместимости с уже существующим API-вызовом (PATCH-подобный
// частичный body), gameUpdateSchema покрывает то же плюс остальные поля.
const gamePatchSchema = gameUpdateSchema;
async function updateGame(req, res) {
  const game = await prisma.game.update({ where: { id: req.params.id }, data: req.body }).catch(() => null);
  if (!game) return res.status(404).json({ error: "игра не найдена" });
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "game_updated",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: game.id, slug: game.slug, fields: Object.keys(req.body || {}) },
  });
  res.json({ ok: true, game });
}

async function deleteGame(req, res) {
  const before = await prisma.game.findUnique({ where: { id: req.params.id } }).catch(() => null);
  await prisma.game.delete({ where: { id: req.params.id } }).catch(() => null);
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "game_deleted",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: req.params.id, slug: before ? before.slug : null, title: before ? before.title : null },
  });
  res.json({ ok: true });
}

// -------------------- Релизы / патчи / новости --------------------
const releaseSchema = z.object({
  gameSlug: z.string().min(1).max(60),
  kind: z.enum(["announce", "release", "patch", "news"]).default("news"),
  title: z.string().min(1).max(160),
  version: z.string().max(30).optional(),
  body: z.string().min(1).max(50000),
  coverUrl: urlOrUploadPath.optional(),
  // Волна 7: slug — явный адрес статьи (если не задан, воркер сгенерирует
  // транслитом при публикации); linkTo — slug курса NeoBrain Learn для
  // перелинковки "статья → курс".
  slug: z.string().max(80).regex(/^[a-z0-9-]+$/, "slug: только a-z, 0-9, дефис").optional(),
  linkTo: z.string().max(80).regex(/^[a-z0-9-]+$/, "linkTo: только a-z, 0-9, дефис").optional(),
});

// Создаём ЧЕРНОВИК релиза (published=false).
async function createRelease(req, res) {
  const release = await prisma.gameRelease.create({ data: { ...req.body, published: false } });
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "release_created",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: release.id, gameSlug: release.gameSlug, kind: release.kind, title: release.title },
  });
  res.json({ ok: true, release });
}

// Публикуем релиз ЧЕРЕЗ ОЧЕРЕДЬ (worker сам выставит published + publishedAt).
async function publishRelease(req, res) {
  const rel = await prisma.gameRelease.findUnique({ where: { id: req.params.id } });
  if (!rel) return res.status(404).json({ error: "релиз не найден" });
  const taskId = await addJob("gameRelease", { releaseId: rel.id });
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "release_published",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: rel.id, gameSlug: rel.gameSlug, title: rel.title, taskId },
  });
  res.status(202).json({ ok: true, task_id: taskId, queue: "game-release" });
}

async function listReleases(_req, res) {
  res.json({ releases: await prisma.gameRelease.findMany({ orderBy: { createdAt: "desc" }, take: 100 }) });
}

// Полное редактирование записи — раньше можно было только создать черновик
// и опубликовать, без возможности исправить опечатку/дату или снять с публикации.
const releaseUpdateSchema = z.object({
  kind: z.enum(["announce", "release", "patch", "news"]).optional(),
  title: z.string().min(1).max(160).optional(),
  version: z.string().max(30).optional().nullable(),
  body: z.string().min(1).max(50000).optional(),
  coverUrl: urlOrUploadPath.optional().nullable(),
  published: z.boolean().optional(), // явно снять с публикации ("вернуть в черновики")
  // Волна 7: редактирование адреса статьи и перелинковки с курсами.
  slug: z.string().max(80).regex(/^[a-z0-9-]+$/, "slug: только a-z, 0-9, дефис").optional().nullable(),
  linkTo: z.string().max(80).regex(/^[a-z0-9-]+$/, "linkTo: только a-z, 0-9, дефис").optional().nullable(),
});
async function updateRelease(req, res) {
  const release = await prisma.gameRelease.update({ where: { id: req.params.id }, data: req.body }).catch(() => null);
  if (!release) return res.status(404).json({ error: "запись не найдена" });
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "release_updated",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: release.id, gameSlug: release.gameSlug, fields: Object.keys(req.body || {}) },
  });
  res.json({ ok: true, release });
}

async function deleteRelease(req, res) {
  const before = await prisma.gameRelease.findUnique({ where: { id: req.params.id } }).catch(() => null);
  await prisma.gameRelease.delete({ where: { id: req.params.id } }).catch(() => null);
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "release_deleted",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { id: req.params.id, gameSlug: before ? before.gameSlug : null, title: before ? before.title : null },
  });
  res.json({ ok: true });
}

// Тезисы админа → пакет из ТРЁХ материалов от LLM: анонс для сайта, пост
// для Telegram-канала и посекундный сценарий видео Shorts/Reels. Ничего не
// публикуется само — только заполняет поля/показывается для копирования,
// админ читает/правит и сам решает, что и куда выкладывать.
// gameSlug необязателен: если это апдейт студии/Studio IDE, а не игры,
// gameSlug просто не передаём — тема берётся из bullets.
const announcementSchema = z.object({
  gameSlug: z.string().min(1).max(60).optional(),
  topic: z.string().max(160).optional(), // напр. "Neobrain Studio IDE" — если это не игра
  bullets: z.string().min(3, "опиши хотя бы вкратце, что изменилось").max(4000),
});
const ANNOUNCEMENT_SYSTEM = `Ты — контент-маркетолог студии 5mb2.ru (игры) и платформы Neobrain.site
(SaaS: деплой, SEO, AI-агент, Studio IDE). На основе тезисов ниже подготовь
ТРИ материала для анонса обновления. Пиши по-русски, живо и по делу, БЕЗ
выдуманных фактов — используй только то, что реально есть в тезисах.

Верни ответ СТРОГО в этом формате — три раздела, метки писать буквально
как показано (===ИМЯ===), без изменений и без текста до первой метки:

===SITE===
Кликабельный анонс для новостной ленты сайта: 2-4 абзаца, с эмодзи, без
markdown-разметки (не используй **, ##, списки через "-").

===TELEGRAM===
Короткий пост для Telegram-канала, до 500 символов: цепляющая первая
строка, 1-3 предложения по сути, эмодзи, и в конце 3-5 хэштегов через
пробел (например #игры #5mb2 #обновление или #neobrain #ai #разработка).

===VIDEO===
Посекундный сценарий 30-секундного ВЕРТИКАЛЬНОГО видео (Shorts/Reels) —
ровно 5 строк, одна на каждый отрезок времени, в формате:
0-6с: [что показать на экране] — голос: "[текст закадрового голоса]"
6-12с: [что показать на экране] — голос: "[текст закадрового голоса]"
12-18с: [что показать на экране] — голос: "[текст закадрового голоса]"
18-24с: [что показать на экране] — голос: "[текст закадрового голоса]"
24-30с: [что показать на экране] — голос: "[текст закадрового голоса]"`;

// Разбирает ответ модели по меткам ===SITE===/===TELEGRAM===/===VIDEO===.
// Если модель (особенно локальная слабая) не соблюла формат — не роняем
// запрос, а честно отдаём весь ответ в siteText и пустые telegram/video.
function parseAnnouncementSections(raw) {
  const text = String(raw || "").trim();
  const sections = { siteText: "", telegramPost: "", videoScript: "" };
  const marker = /===\s*(SITE|TELEGRAM|VIDEO)\s*===/gi;
  const matches = [...text.matchAll(marker)];
  if (!matches.length) {
    sections.siteText = text;
    return sections;
  }
  for (let i = 0; i < matches.length; i++) {
    const name = matches[i][1].toUpperCase();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const content = text.slice(start, end).trim();
    if (name === "SITE") sections.siteText = content;
    else if (name === "TELEGRAM") sections.telegramPost = content;
    else if (name === "VIDEO") sections.videoScript = content;
  }
  return sections;
}

async function generateAnnouncement(req, res) {
  const { gameSlug, topic, bullets } = req.body;
  let topicLine = topic ? `Тема: ${topic}` : "Тема: обновление платформы Neobrain (SaaS/Studio IDE)";
  if (gameSlug) {
    const game = await prisma.game.findUnique({ where: { slug: gameSlug } });
    topicLine = `Игра: ${game?.title || gameSlug}`;
  }
  const messages = [
    { role: "system", content: ANNOUNCEMENT_SYSTEM },
    { role: "user", content: `${topicLine}\n\nТезисы обновления:\n${bullets}` },
  ];
  try {
    const result = await llm.complete({ taskType: "announcement", messages, userId: req.user.id });
    const sections = parseAnnouncementSections(result.text);
    res.json({
      ok: true,
      text: sections.siteText, // обратная совместимость с текущим фронтом
      siteText: sections.siteText,
      telegramPost: sections.telegramPost,
      videoScript: sections.videoScript,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
}

// -------------------- Статические страницы (CMS) --------------------
const pageSchema = z.object({
  site: z.enum(["games", "neobrain"]).default("games"),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9/-]+$/),
  title: z.string().min(1).max(160),
  html: z.string().min(1).max(100000),
});
async function upsertPage(req, res) {
  const { site, slug, title, html } = req.body;
  const page = await prisma.pageStatic.upsert({
    where: { site_slug: { site, slug } },
    update: { title, html },
    create: { site, slug, title, html },
  });
  audit.recordAsync(req, {
    kind: "admin_action",
    action: "page_upserted",
    actorType: "user",
    actorId: req.user ? req.user.id : null,
    details: { site, slug, title },
  });
  res.json({ ok: true, page });
}

module.exports = {
  listGames, createGame, updateGame, deleteGame,
  createRelease, publishRelease, listReleases, updateRelease, deleteRelease,
  generateAnnouncement, announcementSchema, parseAnnouncementSections,
  upsertPage,
  gameSchema, gamePatchSchema, gameUpdateSchema, releaseSchema, releaseUpdateSchema, pageSchema,
};
