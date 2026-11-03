// =============================================================================
//  Очередь долгих AgentTask (BullMQ).
//
//  Producer — HTTP-процесс и outbox-диспетчер (src/agentOutbox.js).
//  Consumer — отдельный сервис agent_worker (src/agentWorker.js).
//  attempts = 1: агент меняет файлы и списывает токены, автоматический retry
//  мог бы дважды изменить проект и дважды списать деньги.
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
  // Модель — подсказка для job; источник истины всё равно AgentTask.model.
  // Не ограничиваем enum: настройки профиля могут содержать модель новее,
  // чем список в этой схеме, и это не должно ломать постановку в очередь.
  model: z.string().max(80).optional(),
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

async function enqueueAgentTask(payload, { jobId = null } = {}) {
  const data = agentTaskJobSchema.parse(payload);
  // jobId по умолчанию — уникальный на попытку: taskId остаётся idempotency-
  // ключом на уровне AgentTask (атомарный claim в API), а старый failed-job
  // с тем же id не блокирует осознанный повторный запуск.
  // Диспетчер outbox передаёт jobId = id записи outbox: повторная доставка
  // той же записи не создаёт второй job.
  const id = jobId || `${data.taskId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const job = await getAgentTaskQueue().add(AGENT_TASK_QUEUE, data, { jobId: id });
  return { jobId: String(job.id), taskId: data.taskId };
}

async function removeAgentTaskJob(jobId) {
  if (!jobId) return false;
  try {
    const job = await getAgentTaskQueue().getJob(String(jobId));
    if (!job) return false;
    await job.remove();
    return true;
  } catch (err) {
    console.error("[agent-queue] remove:", err.message);
    return false;
  }
}

async function getAgentTaskJob(taskId) {
  return getAgentTaskQueue().getJob(String(taskId));
}

module.exports = {
  AGENT_TASK_QUEUE,
  agentTaskJobSchema,
  getAgentTaskQueue,
  enqueueAgentTask,
  removeAgentTaskJob,
  getAgentTaskJob,
};
