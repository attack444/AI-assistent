// =============================================================================
//  Личная история расходов клиента (свои TokenLog), без доступа к чужим данным.
//  Админский агрегированный дашборд — отдельно, см. adminController.js.
// =============================================================================
const prisma = require("../db");
const billingLedger = require("../billingLedger");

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

// Прогресс воронки для кабинета (§3.3): сколько задач/₽ потрачено в текущем
// месяце (честно из TokenLog), остаток стартового баланса — чтобы показать
// «сколько ещё можно попробовать бесплатно» и подтолкнуть к апгрейду.
async function myProgress(req, res) {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);

  const [monthLogs, user] = await Promise.all([
    prisma.tokenLog.findMany({
      where: { userId: req.user.id, createdAt: { gte: start } },
      select: { costRub: true, cached: true, taskType: true },
    }),
    prisma.user.findUnique({ where: { id: req.user.id }, select: { balanceRub: true, monthlyQuota: true } }),
  ]);

  let spentRub = 0;
  let paidTasks = 0;
  let cachedTasks = 0;
  for (const l of monthLogs) {
    spentRub += Number(l.costRub);
    if (l.cached) cachedTasks++;
    else paidTasks++;
  }

  const balance = user ? Number(user.balanceRub) : 0;
  // Стартового денежного бонуса больше нет: онбординг — 3 бесплатные попытки.
  const startBalanceRub = 0;
  const usedStartRub = 0;

  res.json({
    ok: true,
    progress: {
      month: {
        spentRub: Math.round(spentRub * 100) / 100,
        paidTasks,
        cachedTasks,
        tasks: monthLogs.length,
      },
      quota: {
        limit: user?.monthlyQuota ?? 50,
        used: paidTasks,
      },
      balance: {
        current: balance,
        startBalanceRub,
        usedStartRub: Math.round(usedStartRub * 100) / 100,
      },
    },
  });
}

// Личный ledger клиента: hold/debit/release/refund/topup. Только свои записи,
// без доступа к чужим. Это аудит-история, баланс по-прежнему в users.
async function myBilling(req, res) {
  const entries = await billingLedger.listUserEntries(req.user.id, { limit: req.query.limit });
  res.json({
    ok: true,
    entries: entries.map((e) => ({
      id: e.id,
      kind: e.kind,
      amountRub: Number(e.amountRub),
      taskId: e.taskId,
      meta: e.meta || null,
      createdAt: e.createdAt,
    })),
  });
}

module.exports = { myUsage, myProgress, myBilling };
