// =============================================================================
//  ARCHITECTURE PLACEHOLDER — очередь долгих AgentTask.
//
//  Сейчас выполнение AgentTask.run() остаётся в HTTP-процессе (см.
//  controllers/agentController.js). Этот файл НЕ подключён к HTTP-роутам:
//  в очереди пока нет consumer'а, поэтому enqueue сюда задач сломал бы запуск.
//
//  Следующий этап: отдельный worker-сервис забирает job из "agent-task",
//  выполняет runAgentLoop и пишет terminalLogs/status/result в БД. HTTP
//  роут будет только создавать AgentTask + ставить job и возвращать taskId.
// =============================================================================
const { Queue } = require("bullmq");
const { z } = require("zod");
const { connection } = require("../queue");

const AGENT_TASK_QUEUE = "agent-task";

const agentTaskJobSchema = z.object({
  taskId: z.string().uuid(),
  userId: z.string().uuid(),
  projectId: z.string().uuid().nullable().optional(),
  instruction: z.string().min(3).max(4000),
  mode: z.enum(["build", "plan"]).default("build"),
  model: z.enum([
    "deepseek-chat",
    "deepinfra-deepseek-v3",
    "deepinfra-llama-33-70b",
    "claude-3-5-sonnet",
    "mock",
  ]).optional(),
  temperature: z.number().min(0).max(2).optional(),
}).strict();

let queue = null;

function getAgentTaskQueue() {
  if (!queue) {
    queue = new Queue(AGENT_TASK_QUEUE, {
      connection,
      defaultJobOptions: {
        // Один attempt: повторное выполнение задачи агента может повторно
        // списать токены и повторно изменить файлы. Идемпотентность — на
        // уровне worker'а, а не автоматического retry BullMQ.
        attempts: 1,
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });
  }
  return queue;
}

async function enqueueAgentTask(payload) {
  const data = agentTaskJobSchema.parse(payload);
  const job = await getAgentTaskQueue().add(AGENT_TASK_QUEUE, data, {
    // taskId — idempotency key: повторная постановка той же задачи не создаст
    // второй job.
    jobId: data.taskId,
  });
  return { jobId: String(job.id), taskId: data.taskId };
}

async function getAgentTaskJob(taskId) {
  return getAgentTaskQueue().getJob(String(taskId));
}

module.exports = {
  AGENT_TASK_QUEUE,
  agentTaskJobSchema,
  getAgentTaskQueue,
  enqueueAgentTask,
  getAgentTaskJob,
};
