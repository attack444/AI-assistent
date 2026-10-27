// =============================================================================
//  Очереди задач (BullMQ). API кладёт задачу в очередь и СРАЗУ возвращает
//  task_id, а тяжёлую работу делает worker-сервис в фоне.
//
//  Очереди:
//    seo-audit    — пакетный SEO-аудит списка URL
//    game-release — публикация релиза игры (рендер, инвалидация кэша)
//    deploy       — автодеплой проекта клиента
//    learn-check  — изолированный запуск Python-кода ученика (worker + docker)
// =============================================================================
const { Queue, QueueEvents } = require("bullmq");
const IORedis = require("ioredis");
const config = require("./config");

// BullMQ требует соединение с maxRetriesPerRequest=null.
const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });

const queues = {
  seoAudit: new Queue("seo-audit", { connection }),
  gameRelease: new Queue("game-release", { connection }),
  deploy: new Queue("deploy", { connection }),
  learnCheck: new Queue("learn-check", { connection }),
};

// Отдельное соединение для событий: QueueEvents блокирует соединение, и
// делить его с Queue нельзя (иначе встают add/getJob).
const learnCheckEvents = new QueueEvents("learn-check", {
  connection: new IORedis(config.redisUrl, { maxRetriesPerRequest: null }),
});

// Хелпер: добавить задачу и вернуть её id (его отдаём клиенту как task_id).
async function addJob(queueName, data) {
  const queue = queues[queueName];
  if (!queue) throw new Error(`Неизвестная очередь: ${queueName}`);
  // Dynamic-деплой не ретраим: если сборка/запуск упали — нужна правка кода,
  // а не повтор (иначе петля ×N). Static — до 3 попыток (транзиентные сбои).
  const isDynamicDeploy = queueName === "deploy" && data?.type === "dynamic";
  const attempts = isDynamicDeploy ? 1 : 3;
  const job = await queue.add(queueName, data, {
    attempts,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 1000,
    removeOnFail: 1000,
  });
  return job.id;
}

// Узнать статус задачи по id (для поллинга статуса из UI).
async function getJobStatus(queueName, jobId) {
  const queue = queues[queueName];
  if (!queue) throw new Error(`Неизвестная очередь: ${queueName}`);
  const job = await queue.getJob(jobId);
  if (!job) return { id: jobId, state: "not_found" };
  const state = await job.getState(); // waiting | active | completed | failed ...
  return {
    id: job.id,
    state,
    progress: job.progress,
    result: job.returnvalue || null,
    failedReason: job.failedReason || null,
  };
}

// Выполнить код ученика в worker-песочнице и дождаться результата.
// null = воркер недоступен/таймаут — вызывающий откатится на локальный запуск.
async function runLearnPython(code, timeoutMs = 15000) {
  try {
    const job = await queues.learnCheck.add("learn-check", { code }, {
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: 100,
    });
    return await job.waitUntilFinished(learnCheckEvents, timeoutMs);
  } catch (e) {
    console.error("[learn-check] worker недоступен, локальный fallback:", e.message);
    return null;
  }
}

module.exports = { queues, addJob, getJobStatus, runLearnPython, connection, QueueEvents };
