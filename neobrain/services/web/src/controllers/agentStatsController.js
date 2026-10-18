const prisma = require("../db");

async function getStats(req, res) {
  if (!req.user) return res.status(401).json({ error: "нужен вход" });
  const userId = req.user.id;

  try {
    // 1. Общая агрегация (за всё время)
    const [tokenAgg, taskCount] = await Promise.all([
      prisma.tokenLog.aggregate({
        where: { userId, taskType: "agent" },
        _sum: { promptTokens: true, outputTokens: true, costRub: true },
      }),
      prisma.agentTask.count({ where: { userId } }),
    ]);

    // 2. Разбивка по моделям
    const byModel = await prisma.tokenLog.groupBy({
      by: ["model"],
      where: { userId, taskType: "agent" },
      _sum: { costRub: true, promptTokens: true, outputTokens: true },
      _count: true,
    });

    // 3. Статистика за последние 7 дней (для мини-графика)
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    
    const dailyStats = await prisma.$queryRaw`
      SELECT DATE("createdAt") as date, SUM("costRub") as cost, COUNT(*) as tasks
      FROM token_logs
      WHERE "userId" = ${userId} AND "taskType" = 'agent' AND "createdAt" >= ${weekAgo}
      GROUP BY DATE("createdAt")
      ORDER BY date ASC
    `;

    res.json({
      totalCost: Number(tokenAgg._sum.costRub || 0),
      totalPromptTokens: tokenAgg._sum.promptTokens || 0,
      totalOutputTokens: tokenAgg._sum.outputTokens || 0,
      tasksCount: taskCount,
      byModel: byModel.map(m => ({
        model: m.model,
        cost: Number(m._sum.costRub || 0),
        promptTokens: m._sum.promptTokens || 0,
        outputTokens: m._sum.outputTokens || 0,
        tasks: m._count,
      })),
      dailyStats: dailyStats.map(d => ({
        date: d.date,
        cost: Number(d.cost || 0),
        tasks: Number(d.tasks || 0),
      })),
    });
  } catch (err) {
    console.error("[stats] error:", err);
    res.status(500).json({ error: "ошибка статистики" });
  }
}

module.exports = { getStats };
