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
const { failTaskAndRelease } = require("./agentBilling");

const QUEUE_NAME = "agent-task";
const CONCURRENCY = Math.max(1, Number(process.env.AGENT_WORKER_CONCURRENCY || 2));

const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });

async function failTask(taskId, userId, message) {
  const ok = await failTaskAndRelease({
    taskId,
    userId,
    message: message || "Критический сбой выполнения",
    statuses: ["queued", "running"],
    refundCost: true,
  }).catch(() => false);
  if (!ok) return;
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

// Watchdog живёт рядом с consumer'ом: именно этот процесс продлевает lease,
// поэтому он же замечает задачи, чей worker умер.
const watchdog = require("./agentWatchdog");
watchdog.start();

async function shutdown(signal) {
  console.log(`[agent-worker] ${signal}, shutting down`);
  watchdog.stop();
  await worker.close().catch(() => {});
  await connection.quit().catch(() => {});
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

console.log(`[agent-worker] listening queue=${QUEUE_NAME} concurrency=${CONCURRENCY}`);
