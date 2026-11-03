// =============================================================================
//  Transactional outbox для AgentTask.
//
//  Проблема, которую решает файл:
//    startTask коммитит task.status = queued и только ПОСЛЕ этого делает
//    queue.add(). Если web упадёт между этими двумя действиями, задача
//    навсегда останется queued: BullMQ о ней не знает, worker её не заберёт.
//
//  Решение:
//    в одной транзакции с задачей создаётся запись agent_task_outbox;
//    диспетчер (этот файл, интервал в web-процессе) забирает pending-записи
//    через FOR UPDATE SKIP LOCKED и ставит job с jobId = id записи outbox.
//    Повторная доставка той же записи не создаёт второй job (BullMQ jobId),
//    а падение процесса между queue.add и UPDATE лечится идемпотентно.
// =============================================================================
const prisma = require("./db");
const { enqueueAgentTask } = require("./workers/queue");
const { appendTaskEvent } = require("./agentEventStore");
const { failTaskAndRelease } = require("./agentBilling");

const MAX_ATTEMPTS = Math.max(1, Number(process.env.AGENT_OUTBOX_MAX_ATTEMPTS || 20));
const INTERVAL_MS = Math.max(500, Number(process.env.AGENT_OUTBOX_INTERVAL_MS || 2000));

let timer = null;
let started = false;
let running = false;

function backoffMs(attempts) {
  // 2s, 4s, 8s … не больше минуты.
  return Math.min(60_000, 2000 * Math.pow(2, Math.max(0, Number(attempts) - 1)));
}

async function claimBatch(limit = 10) {
  return prisma.$queryRaw`
    UPDATE "agent_task_outbox" AS o
       SET "status" = 'dispatching',
           "attempts" = o."attempts" + 1,
           "updatedAt" = CURRENT_TIMESTAMP
      FROM (
        SELECT "id" FROM "agent_task_outbox"
         WHERE "attempts" < ${MAX_ATTEMPTS}
           AND (
             ("status" = 'pending' AND "availableAt" <= CURRENT_TIMESTAMP)
             -- Процесс мог умереть между claim и queue.add: возвращаем такую
             -- запись в оборот. Повторный queue.add с тем же jobId безопасен.
             OR ("status" = 'dispatching' AND "updatedAt" < CURRENT_TIMESTAMP - INTERVAL '3 minutes')
           )
         ORDER BY "createdAt" ASC
         LIMIT ${Math.min(Math.max(Number(limit) || 1, 1), 50)}
         FOR UPDATE SKIP LOCKED
      ) AS s
     WHERE o."id" = s."id"
     RETURNING o."id" AS "id", o."taskId" AS "taskId", o."attempts" AS "attempts"
  `;
}

async function markFailed(row, message) {
  await prisma.agentTaskOutbox
    .updateMany({
      where: { id: row.id },
      data: { status: "failed", lastError: String(message || "").slice(0, 1000) },
    })
    .catch(() => {});
  const failed = await failTaskAndRelease({
    taskId: row.taskId,
    userId: row.userId,
    message: "Не удалось поставить задачу в очередь",
    statuses: ["queued"],
  }).catch(() => false);
  if (failed) {
    await appendTaskEvent({
      taskId: row.taskId,
      userId: row.userId,
      type: "run.failed",
      payload: {
        status: "failed",
        text: "[Error] Не удалось поставить задачу в очередь",
        error: String(message || "").slice(0, 500),
      },
    }).catch(() => {});
  }
}

async function dispatchRow(row) {
  const task = await prisma.agentTask
    .findFirst({
      where: { id: row.taskId },
      select: {
        id: true,
        userId: true,
        projectId: true,
        instruction: true,
        mode: true,
        model: true,
        status: true,
      },
    })
    .catch(() => null);

  if (!task) {
    await prisma.agentTaskOutbox.updateMany({ where: { id: row.id }, data: { status: "failed", lastError: "task not found" } }).catch(() => {});
    return false;
  }
  row.userId = task.userId;

  // Пока запись лежала в outbox, задачу могли отменить или запустить иначе.
  if (task.status !== "queued") {
    await prisma.agentTaskOutbox
      .updateMany({ where: { id: row.id }, data: { status: "cancelled", lastError: `task status: ${task.status}` } })
      .catch(() => {});
    return false;
  }

  try {
    const { jobId } = await enqueueAgentTask(
      {
        taskId: task.id,
        userId: task.userId,
        projectId: task.projectId || undefined,
        instruction: task.instruction,
        mode: task.mode === "plan" ? "plan" : "build",
        model: task.model || undefined,
      },
      { jobId: row.id }
    );
    const marked = await prisma.agentTaskOutbox.updateMany({
      where: { id: row.id, status: "dispatching" },
      data: { status: "dispatched", jobId, dispatchedAt: new Date(), lastError: "" },
    });
    if (!marked.count) {
      // Пользователь отменил задачу, пока мы ставили job: не перетираем
      // статус outbox и не пишем «передана исполнителю».
      return false;
    }
    await appendTaskEvent({
      taskId: task.id,
      userId: task.userId,
      type: "queue.dispatched",
      payload: { text: "[Queue] Задача передана исполнителю" },
    }).catch(() => {});
    return true;
  } catch (err) {
    const attempts = Number(row.attempts || 1);
    if (attempts >= MAX_ATTEMPTS) {
      await markFailed(row, err.message);
      return false;
    }
    const retryAt = new Date(Date.now() + backoffMs(attempts));
    await prisma.agentTaskOutbox
      .updateMany({
        where: { id: row.id },
        data: { status: "pending", lastError: String(err.message || "").slice(0, 1000), availableAt: retryAt },
      })
      .catch(() => {});
    console.error(`[agent-outbox] dispatch ${row.id} attempt ${attempts}:`, err.message);
    return false;
  }
}

async function dispatchBatch(limit = 10) {
  const rows = await claimBatch(limit);
  let ok = 0;
  for (const row of rows) {
    if (await dispatchRow(row)) ok++;
  }
  return { claimed: rows.length, dispatched: ok };
}

// Немедленная попытка после старта задачи: не ждём следующего тика.
async function dispatchById(outboxId) {
  if (!outboxId) return false;
  const claimed = await prisma.agentTaskOutbox
    .updateMany({
      where: { id: outboxId, status: "pending", attempts: { lt: MAX_ATTEMPTS } },
      data: { status: "dispatching", attempts: { increment: 1 } },
    })
    .catch(() => ({ count: 0 }));
  if (!claimed.count) return false;
  const row = await prisma.agentTaskOutbox.findUnique({ where: { id: outboxId } }).catch(() => null);
  if (!row) return false;
  return dispatchRow(row);
}

// Отмена: снимаем ещё не доставленную запись и возвращаем jobId, чтобы
// контроллер мог удалить уже поставленный, но ещё не взятый job.
async function cancelOutboxForTask(taskId) {
  if (!taskId) return [];
  const rows = await prisma.agentTaskOutbox
    .findMany({
      where: { taskId, status: { in: ["pending", "dispatching", "dispatched"] } },
      select: { jobId: true },
    })
    .catch(() => []);
  await prisma.agentTaskOutbox
    .updateMany({
      where: { taskId, status: { in: ["pending", "dispatching", "dispatched"] } },
      data: { status: "cancelled", lastError: "cancelled by user" },
    })
    .catch(() => {});
  return rows.map((r) => r.jobId).filter(Boolean);
}

function startOutboxDispatcher() {
  if (started) return;
  started = true;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await dispatchBatch();
    } catch (err) {
      console.error("[agent-outbox] sweep:", err.message);
    } finally {
      running = false;
    }
  };

  const first = setTimeout(tick, 1500);
  first.unref?.();
  timer = setInterval(tick, INTERVAL_MS);
  timer.unref?.();
  console.log(`[agent-outbox] dispatcher started (interval=${INTERVAL_MS}ms, maxAttempts=${MAX_ATTEMPTS})`);
}

function stopOutboxDispatcher() {
  if (timer) clearInterval(timer);
  timer = null;
  started = false;
}

module.exports = {
  MAX_ATTEMPTS,
  backoffMs,
  claimBatch,
  dispatchBatch,
  dispatchById,
  cancelOutboxForTask,
  startOutboxDispatcher,
  stopOutboxDispatcher,
};
