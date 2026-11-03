// =============================================================================
//  Watchdog зависших AgentTask.
//
//  Проблема: если agent_worker убит (OOM, рестарт ноды) без BullMQ failed-
//  события, задача остаётся running навсегда: hold заморожен, пользователь
//  ждёт, повторный запуск заблокирован.
//
//  Решение: worker продлевает leaseUntil/heartbeatAt, пока жив. Watchdog
//  периодически завершает задачи с истёкшим lease через атомарный
//  UPDATE ... WHERE status='running', освобождает hold и возвращает бесплатную
//  попытку, если модель ничего не потратила.
//
//  Отдельно закрываем «вечно queued»: задача, которую outbox так и не смог
//  доставить (Redis лежал дольше retry-бюджета), не должна висеть сутками.
// =============================================================================
const prisma = require("./db");
const { failTaskAndRelease } = require("./agentBilling");
const { appendTaskEvent } = require("./agentEventStore");

const INTERVAL_MS = Math.max(10_000, Number(process.env.AGENT_WATCHDOG_INTERVAL_MS || 60_000));
const RUNNING_GRACE_MS = Math.max(60_000, Number(process.env.AGENT_WATCHDOG_RUNNING_MS || 5 * 60_000));
const QUEUED_TIMEOUT_MS = Math.max(60_000, Number(process.env.AGENT_WATCHDOG_QUEUED_MS || 15 * 60_000));

let timer = null;
let sweeping = false;

async function failOne(task, message, statuses) {
  const ok = await failTaskAndRelease({
    taskId: task.id,
    userId: task.userId,
    message,
    statuses,
    // Умерший worker мог успеть списать часть денег — за неполученный
    // результат возвращаем фактический debit. Для queued дебета ещё нет.
    refundCost: statuses.includes("running"),
  }).catch((err) => {
    console.error("[agent-watchdog] fail:", err.message);
    return false;
  });
  if (!ok) return false;
  await appendTaskEvent({
    taskId: task.id,
    userId: task.userId,
    type: "run.failed",
    payload: { status: "failed", text: `[Error] ${message}`, error: message },
  }).catch(() => {});
  console.error(`[agent-watchdog] task ${task.id} → failed: ${message}`);
  return true;
}

async function sweep(now = new Date()) {
  const runningBefore = new Date(now.getTime() - RUNNING_GRACE_MS);
  const queuedBefore = new Date(now.getTime() - QUEUED_TIMEOUT_MS);

  // leaseUntil < now: worker не продлил аренду. Для старых строк без lease
  // (до миграции) страхуемся по startedAt.
  const running = await prisma.agentTask.findMany({
    where: {
      status: "running",
      OR: [
        { leaseUntil: { lt: now } },
        { AND: [{ leaseUntil: null }, { startedAt: { lt: runningBefore } }] },
      ],
    },
    select: { id: true, userId: true },
    orderBy: { startedAt: "asc" },
    take: 50,
  }).catch(() => []);
  let failed = 0;
  for (const task of running) {
    if (await failOne(task, "Выполнение прервано: worker не отвечает (истёк lease).", ["running"])) failed++;
  }

  const queued = await prisma.agentTask.findMany({
    where: { status: "queued", queuedAt: { lt: queuedBefore } },
    select: { id: true, userId: true },
    orderBy: { queuedAt: "asc" },
    take: 50,
  }).catch(() => []);
  for (const task of queued) {
    if (await failOne(task, "Задача не попала в очередь за отведённое время.", ["queued"])) failed++;
  }

  return { running: running.length, queued: queued.length, failed };
}

function start() {
  if (timer) return;
  const tick = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      const r = await sweep();
      if (r.failed) console.log(`[agent-watchdog] sweep: failed=${r.failed} running=${r.running} queued=${r.queued}`);
    } catch (err) {
      console.error("[agent-watchdog] sweep:", err.message);
    } finally {
      sweeping = false;
    }
  };
  const first = setTimeout(tick, 10_000);
  first.unref?.();
  timer = setInterval(tick, INTERVAL_MS);
  timer.unref?.();
  console.log(`[agent-watchdog] started (interval=${INTERVAL_MS}ms, queuedTimeout=${QUEUED_TIMEOUT_MS}ms)`);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { sweep, start, stop };
