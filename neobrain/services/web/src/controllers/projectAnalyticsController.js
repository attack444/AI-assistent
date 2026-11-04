// =============================================================================
//  Аналитика клиентских сайтов (2026-10-25).
//
//  POST /api/analytics/track — публичный, без CSRF (как beacon Метрики).
//    Body: { projectId, path, referrer, sessionId }
//    Пишет: ProjectVisit (projectId + date, pageviews++), Redis Set для
//    уникальных визитов `pv:u:<projectId>:<YYYY-MM-DD>` (TTL 30 дней).
//    Rate-limit: на уровне nginx/express (см. app.js).
//
//  GET /api/projects/:id/analytics — авторизованный, только владелец проекта.
//    Возвращает: { days: [...], totals: {pageviews, visitors}, sources?, pages? }
//    За 7/30/90 дней. Для источников и страниц — Redis hash `pv:s` / `pv:p`.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const redis = require("../redis");

const trackSchema = z.object({
  projectId: z.string().uuid(),
  path: z.string().max(500).optional(),
  referrer: z.string().max(500).optional(),
  sessionId: z.string().max(64).optional(),
});

// POST /api/analytics/track — принимает beacon от трекера на клиентском сайте.
async function track(req, res) {
  const parsed = trackSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(204).end(); // не палим ошибки

  const { projectId, path, referrer, sessionId } = parsed.data;

  // Проверяем, что проект существует и опубликован
  let project;
  try {
    project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, published: true, slug: true, domain: true },
    });
    if (!project || !project.published) return res.status(204).end();
  } catch { return res.status(204).end(); }

  // Проверка Origin (защита от накрутки статистики)
  const origin = req.get("origin") || req.get("referer");
  if (origin) {
    try {
      const host = new URL(origin).hostname;
      const allowedHosts = [`${project.slug}.neobrain.site`, "neobrain.site", "5mb2.ru", "www.5mb2.ru"];
      if (project.domain) allowedHosts.push(project.domain);
      
      // Разрешаем localhost для разработки
      const isLocal = host === "localhost" || host === "127.0.0.1";
      
      if (!isLocal && !allowedHosts.includes(host)) {
        return res.status(204).end();
      }
    } catch { return res.status(204).end(); }
  } else {
    // Если Origin вообще нет (curl, боты) — блокируем
    return res.status(204).end();
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const dayKey = today.toISOString().slice(0, 10);

  // 1) project_visits: upsert pageviews (атомарный инкремент)
  try {
    await prisma.projectVisit.upsert({
      where: { projectId_date: { projectId, date: today } },
      update: { pageviews: { increment: 1 } },
      create: { projectId, date: today, pageviews: 1 },
    });
  } catch (e) {
    // не валим beacon из-за ошибки БД
    return res.status(204).end();
  }

  // 2) Redis: уникальные визиты + источники + страницы (best-effort)
  try {
    if (sessionId) {
      const setKey = `pv:u:${projectId}:${dayKey}`;
      await redis.sadd(setKey, sessionId);
      await redis.expire(setKey, 30 * 24 * 60 * 60);
    }
    if (path) {
      await redis.hincrby(`pv:p:${projectId}:${dayKey}`, path.slice(0, 200), 1);
      await redis.expire(`pv:p:${projectId}:${dayKey}`, 30 * 24 * 60 * 60);
    }
    if (referrer) {
      let src = "direct";
      try {
        const u = new URL(referrer);
        src = u.hostname.replace(/^www\./, "");
      } catch { /* невалидный URL — direct */ }
      await redis.hincrby(`pv:s:${projectId}:${dayKey}`, src, 1);
      await redis.expire(`pv:s:${projectId}:${dayKey}`, 30 * 24 * 60 * 60);
    }
  } catch { /* Redis недоступен — не валим */ }

  res.status(204).end();
}

// Внутренняя функция: собрать аналитику по проекту за N дней.
// Вызывается и из API (/api/projects/:id/analytics), и из SSR-страницы
// (/s/<slug>/analytics). Авторизация — на стороне вызывающего.
async function getStats(projectId, days) {
  days = Math.min(90, Math.max(1, Number(days) || 7));
  const from = new Date();
  from.setUTCHours(0, 0, 0, 0);
  from.setUTCDate(from.getUTCDate() - (days - 1));

  const visits = await prisma.projectVisit.findMany({
    where: { projectId, date: { gte: from } },
    orderBy: { date: "asc" },
    select: { date: true, pageviews: true },
  });

  const dayMap = new Map();
  for (let i = 0; i < days; i++) {
    const d = new Date(from);
    d.setUTCDate(from.getUTCDate() + i);
    dayMap.set(d.toISOString().slice(0, 10), { pageviews: 0, visitors: 0 });
  }
  for (const v of visits) {
    const k = v.date.toISOString().slice(0, 10);
    if (dayMap.has(k)) dayMap.get(k).pageviews = v.pageviews;
  }
  try {
    for (const [k, obj] of dayMap) {
      obj.visitors = await redis.scard(`pv:u:${projectId}:${k}`);
    }
  } catch {}

  const sources = {};
  const pages = {};
  try {
    for (const k of dayMap.keys()) {
      const [s, p] = await Promise.all([
        redis.hgetall(`pv:s:${projectId}:${k}`),
        redis.hgetall(`pv:p:${projectId}:${k}`),
      ]);
      for (const [key, val] of Object.entries(s || {})) sources[key] = (sources[key] || 0) + Number(val);
      for (const [key, val] of Object.entries(p || {})) pages[key] = (pages[key] || 0) + Number(val);
    }
  } catch {}

  const series = Array.from(dayMap.entries()).map(([date, o]) => ({
    date, pageviews: o.pageviews, visitors: o.visitors,
  }));
  const totals = {
    pageviews: series.reduce((a, b) => a + b.pageviews, 0),
    visitors: series.reduce((a, b) => a + b.visitors, 0),
  };

  return {
    days,
    series,
    totals,
    sources: Object.entries(sources).map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    pages: Object.entries(pages).map(([path, count]) => ({ path, count })).sort((a, b) => b.count - a.count).slice(0, 10),
  };
}

// GET /api/projects/:id/analytics — только владелец проекта.
async function stats(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const data = await getStats(project.id, req.query.days);
  res.json(data);
}

module.exports = { track, stats, getStats };
