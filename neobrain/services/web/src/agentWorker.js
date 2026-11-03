// =============================================================================
//  agent_worker — отдельный процесс Swarm для долгих AgentTask.
//  Запускается той же web-сборкой: `node src/agentWorker.js`.
// =============================================================================
const IORedis = require("ioredis");
const { Worker } = require("bullmq");
const config = require("./config");
const prisma = require("./db");
const { executeAgentTask } = require("./agentTaskRunner");
const { appendTaskEvent } = require("./agentEventStore");

const QUEUE_NAME = "agent-task";
const CONCURRENCY = Math.max(1, Number(process.env.AGENT_WORKER_CONCURRENCY || 2));

const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });

async function failTask(taskId, userId, message) {
  const task = await prisma.agentTask.findFirst({
    where: { id: taskId, userId },
    select: { reservedRub: true },
  }).catch(() => null);
  await prisma.agentTask.updateMany({
    where: { id: taskId, userId },
    data: {
      status: "failed",
      result: String(message || "Критический сбой выполнения").slice(0, 40000),
      reservedRub: 0,
      finishedAt: new Date(),
    },
  }).catch(() => {});
  if (task) {
    await prisma.$executeRaw`
      UPDATE "users"
      SET "reservedRub" = GREATEST(0, "reservedRub" - ${Number(task.reservedRub || 0)}::numeric)
      WHERE "id" = ${userId}
    `.catch(() => {});
  }
  await appendTaskEvent({
    taskId,
    userId,
    type: "run.failed",
    payload: { status: "failed", text: "[Error] Критический сбой выполнения", error: message },
  }).catch(() => {});
}

const worker = new Worker(
  QUEUE_NAME,
  async (job) => {
    const { taskId, userId } = job.data || {};
    if (!taskId || !userId) throw new Error("agent-task: taskId/userId обязательны");
    return executeAgentTask(taskId, userId);
  },
  {
    connection,
    concurrency: CONCURRENCY,
    lockDuration: 60 * 1000,
    stalledInterval: 30 * 1000,
    maxStalledCount: 1,
  }
);

worker.on("completed", (job, result) => {
  console.log(`[agent-worker] completed ${job.id} ${result?.status || ""}`);
});
worker.on("failed", async (job, err) => {
  console.error(`[agent-worker] failed ${job?.id}:`, err.message);
  const { taskId, userId } = job?.data || {};
  if (taskId && userId) await failTask(taskId, userId, err.message);
});
worker.on("error", (err) => console.error("[agent-worker] error:", err.message));

async function shutdown(signal) {
  console.log(`[agent-worker] ${signal}, shutting down`);
  await worker.close().catch(() => {});
  await connection.quit().catch(() => {});
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

console.log(`[agent-worker] listening queue=${QUEUE_NAME} concurrency=${CONCURRENCY}`);
