// =============================================================================
//  Общие операции биллинга AgentTask.
//
//  Раньше releaseReservation/refundFreeAttempt были скопированы в controller,
//  runner и worker. Одна формула на четыре места — гарантированный источник
//  расхождений: где-то освобождали весь reservedRub пользователя, где-то
//  только hold задачи. Здесь единственная реализация.
// =============================================================================
const prisma = require("./db");
const billingLedger = require("./billingLedger");

// Освободить hold. amount == null — снять весь резерв пользователя (legacy,
// только для случаев, когда сумма неизвестна).
async function releaseReservation(userId, amount = null, { taskId = null, kind = "release", meta = null } = {}) {
  if (!userId) return;
  if (amount != null) {
    const value = Number(amount);
    if (!(value > 0)) return;
    await prisma.$executeRaw`
      UPDATE "users"
      SET "reservedRub" = GREATEST(0, "reservedRub" - ${value}::numeric)
      WHERE "id" = ${userId}
    `.catch(() => {});
    await billingLedger.recordRelease({ userId, taskId, amountRub: value, meta });
    return;
  }
  await prisma.user.updateMany({ where: { id: userId }, data: { reservedRub: 0 } }).catch(() => {});
}

// Вернуть бесплатную попытку. Вызывать только когда модель ещё не списала
// деньги (costRub = 0): иначе пользователь получит бесплатный повтор поверх
// уже потраченных токенов.
async function refundFreeAttempt(userId) {
  if (!userId) return;
  await prisma.user.updateMany({ where: { id: userId }, data: { freeAttemptsLeft: { increment: 1 } } }).catch(() => {});
}

// Терминальный перевод задачи в failed с освобождением hold.
// statuses ограничивает допустимые исходные статусы: watchdog не должен
// «убивать» задачу, которую worker уже завершил или отменил пользователь.
// Возвращает true, только если именно этот вызов выиграл атомарный переход.
async function failTaskAndRelease({
  taskId,
  userId,
  message,
  statuses = ["queued", "running"],
  refundIfUnbilled = true,
  refundCost = false,
} = {}) {
  if (!taskId || !userId) return false;
  const task = await prisma.agentTask
    .findFirst({
      where: { id: taskId, userId },
      select: { reservedRub: true, freeAttempt: true, costRub: true, billingUserId: true },
    })
    .catch(() => null);
  if (!task) return false;

  const updated = await prisma.agentTask
    .updateMany({
      where: { id: taskId, userId, status: { in: statuses } },
      data: {
        status: "failed",
        result: String(message || "Критический сбой выполнения").slice(0, 40000),
        reservedRub: 0,
        leaseUntil: null,
        finishedAt: new Date(),
      },
    })
    .catch(() => ({ count: 0 }));
  if (!updated.count) return false;

  // llm.complete(hold) уже списал стоимость из reservedRub; возвращаем только
  // остаток этой задачи, иначе пострадает резерв параллельной.
  const billingUserId = task.billingUserId || userId;
  const remaining = Math.max(0, Number(task.reservedRub || 0) - Number(task.costRub || 0));
  await releaseReservation(billingUserId, remaining, { taskId, meta: { status: "failed" } });

  // Системный сбой worker'а/watchdog'а после частичного дебета: клиент не
  // получил результат, поэтому возвращаем фактически списанное. Обычные
  // ошибки задачи (failed по качеству) сюда не попадают — там refundCost=false.
  const spent = Number(task.costRub || 0);
  if (refundCost && spent > 0) {
    await prisma.user
      .update({ where: { id: billingUserId }, data: { balanceRub: { increment: spent } } })
      .catch(() => {});
    await billingLedger.recordRefund({
      userId: billingUserId, taskId, amountRub: spent, reason: message,
      meta: { source: "system_failure" },
    });
    await prisma.agentTask.updateMany({ where: { id: taskId }, data: { costRub: 0 } }).catch(() => {});
  }

  if (refundIfUnbilled && task.freeAttempt && Number(task.costRub || 0) <= 0) {
    await refundFreeAttempt(billingUserId);
  }
  return true;
}

module.exports = { releaseReservation, refundFreeAttempt, failTaskAndRelease };
