// =============================================================================
//  Событийная аналитика: приём событий с клиента и агрегаты для дашборда.
//
//  POST /api/analytics/event — публичный (как beacon Метрики): принимает
//    событие, пишет в фоне, отвечает 204. Не требует CSRF — ничего не меняет
//    в состоянии пользователя, только пишет строку аналитики.
//  GET /api/admin/analytics — агрегаты для админ-дашборда (по дням/событиям/
//    сайтам + уникальные сессии/пользователи).
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");

const eventSchema = z.object({
  name: z.string().min(1).max(64),
  path: z.string().max(500).optional(),
  props: z.record(z.unknown()).optional(),
});

// Приём события с клиента (fetch из common.js / страниц).
function record(req, res) {
  const parsed = eventSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: "неверные данные" });
  const { name, path, props } = parsed.data;
  recordEvent(req, res, name, { ...(props || {}), path });
  res.status(204).end();
}

// Агрегаты для дашборда. Тянем события за период и считаем в JS (на больших
// объёмах можно вынести в SQL GROUP BY / materialized view).
async function stats(req, res) {
  const to = req.query.to ? new Date(req.query.to) : new Date();
  const from = req.query.from
    ? new Date(req.query.from)
    : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const events = await prisma.analyticsEvent.findMany({
    where: { createdAt: { gte: from, lte: to } },
    select: { name: true, site: true, userId: true, sessionId: true, createdAt: true },
  });

  const byDay = {};
  const byEvent = {};
  const bySite = {};
  const sessions = new Set();
  const users = new Set();

  for (const e of events) {
    const day = e.createdAt.toISOString().slice(0, 10);
    byDay[day] = byDay[day] || {};
    byDay[day][e.name] = (byDay[day][e.name] || 0) + 1;
    byEvent[e.name] = (byEvent[e.name] || 0) + 1;
    bySite[e.site] = (bySite[e.site] || 0) + 1;
    if (e.sessionId) sessions.add(e.sessionId);
    if (e.userId) users.add(e.userId);
  }

  const days = Object.keys(byDay).sort();
  const eventNames = Object.keys(byEvent).sort();
  const series = eventNames.map((name) => ({
    name,
    data: days.map((d) => byDay[d][name] || 0),
  }));

  res.json({
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    totals: {
      events: events.length,
      uniqueSessions: sessions.size,
      uniqueUsers: users.size,
    },
    days,
    eventNames,
    series,
    byEvent: Object.entries(byEvent)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    bySite,
  });
}

module.exports = { record, stats, eventSchema };
