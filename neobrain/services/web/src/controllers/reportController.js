// =============================================================================
//  Личная история расходов клиента (свои TokenLog), без доступа к чужим данным.
//  Админский агрегированный дашборд — отдельно, см. adminController.js.
// =============================================================================
const prisma = require("../db");

async function myUsage(req, res) {
  const take = Math.min(Number(req.query.limit) || 50, 200);
  const logs = await prisma.tokenLog.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take,
    include: { project: { select: { name: true } } },
  });

  let totalRub = 0;
  let cachedCount = 0;
  for (const l of logs) {
    totalRub += Number(l.costRub);
    if (l.cached) cachedCount++;
  }

  res.json({
    ok: true,
    totals: {
      totalRub: Math.round(totalRub * 100) / 100,
      tasks: logs.length,
      cached: cachedCount,
    },
    logs: logs.map((l) => ({
      id: l.id,
      taskType: l.taskType,
      model: l.model,
      costRub: Number(l.costRub),
      cached: l.cached,
      project: l.project?.name || null,
      createdAt: l.createdAt,
    })),
  });
}

module.exports = { myUsage };
