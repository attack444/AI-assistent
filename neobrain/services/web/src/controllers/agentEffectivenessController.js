// =============================================================================
//  ЭФФЕКТИВНОСТЬ ИИ-АГЕНТА — агрегаты для панели владельца.
//
//  Данные уже лежат в БД (agent_tasks + agent_task_events), здесь только
//  собираем их в показатели: успешность, отмены, цена, кэш, бесплатные
//  попытки, длительность, удержание (сколько пользователей вернулось за
//  2-й/3-й задачей) и тренд за 7 дней.
//  GET /api/admin/agent-effectiveness — только роль admin.
// =============================================================================
const prisma = require("../db");

function safeNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

async function stats(_req, res) {
  const [byStatus, totals, cachedCount, freeCount, costAgg, usersWithTasks, eventsByType, recentFinished] =
    await Promise.all([
      prisma.agentTask.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.agentTask.count(),
      prisma.agentTask.count({ where: { cached: true } }),
      prisma.agentTask.count({ where: { freeAttempt: true } }),
      prisma.agentTask.aggregate({
        _avg: { costRub: true },
        _sum: { costRub: true },
        _max: { costRub: true },
      }),
      prisma.agentTask.groupBy({ by: ["userId"], _count: { _all: true } }),
      prisma.agentTaskEvent.groupBy({ by: ["type"], _count: { _all: true } }),
      prisma.agentTask.findMany({
        where: { startedAt: { not: null }, finishedAt: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 1000,
        select: { startedAt: true, finishedAt: true },
      }),
    ]);

  const statusCounts = {};
  for (const s of byStatus) statusCounts[s.status] = s._count._all;

  const done = statusCounts.completed || 0;
  const failed = statusCounts.failed || 0;
  const cancelled = statusCounts.cancelled || 0;
  const finished = done + failed + cancelled;

  // Удержание: распределение пользователей по числу запущенных задач.
  const retention = { one: 0, two: 0, threePlus: 0 };
  for (const u of usersWithTasks) {
    const n = u._count._all;
    if (n >= 3) retention.threePlus++;
    else if (n === 2) retention.two++;
    else retention.one++;
  }

  // Медиана длительности задачи (старт → финиш) по последним 1000.
  let medianDurationMs = null;
  if (recentFinished.length) {
    const durs = recentFinished
      .map((t) => new Date(t.finishedAt).getTime() - new Date(t.startedAt).getTime())
      .filter((d) => Number.isFinite(d) && d >= 0)
      .sort((a, b) => a - b);
    if (durs.length) medianDurationMs = durs[Math.floor(durs.length / 2)];
  }

  // Тренд за 7 дней (по дате создания).
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const recent = await prisma.agentTask.findMany({
    where: { createdAt: { gte: since } },
    select: { createdAt: true, status: true },
    orderBy: { createdAt: "asc" },
  });
  const trend = [];
  for (let i = 6; i >= 0; i--) {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    dayStart.setDate(dayStart.getDate() - i);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const bucket = { day: dayStart.toISOString().slice(0, 10), tasks: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const t of recent) {
      const ts = new Date(t.createdAt).getTime();
      if (ts >= dayStart.getTime() && ts < dayEnd.getTime()) {
        bucket.tasks++;
        if (t.status === "completed") bucket.completed++;
        else if (t.status === "failed") bucket.failed++;
        else if (t.status === "cancelled") bucket.cancelled++;
      }
    }
    trend.push(bucket);
  }

  const eventCounts = {};
  for (const e of eventsByType) eventCounts[e.type] = e._count._all;

  res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    totals: {
      tasks: totals,
      completed: done,
      failed,
      cancelled,
      running: statusCounts.running || 0,
      queued: statusCounts.queued || 0,
      pending: statusCounts.pending || 0,
      successRate: finished ? round1((done / finished) * 100) : null,
    },
    cost: {
      avgRub: round1(safeNum(costAgg._avg.costRub)),
      sumRub: round1(safeNum(costAgg._sum.costRub)),
      maxRub: round1(safeNum(costAgg._max.costRub)),
    },
    cachedShare: totals ? round1((cachedCount / totals) * 100) : 0,
    freeShare: totals ? round1((freeCount / totals) * 100) : 0,
    retention: { usersWithTasks: usersWithTasks.length, ...retention },
    medianDurationMs,
    events: eventCounts,
    trend,
  });
}

module.exports = { stats };
