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
  run: new Queue("run", { connection }),
};

// Отдельное соединение для событий: QueueEvents блокирует соединение, и
// делить его с Queue нельзя (иначе встают add/getJob).
const learnCheckEvents = new QueueEvents("learn-check", {
  connection: new IORedis(config.redisUrl, { maxRetriesPerRequest: null }),
});
const runEvents = new QueueEvents("run", {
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

// -----------------------------------------------------------------------------
//  Статус задачи С ПРОВЕРКОЙ ВЛАДЕЛЬЦА (закрывает IDOR).
//
//  Было: GET /api/tasks/:queue/:id и /api/integrations/status/:queue/:id
//  отдавали job.returnvalue кому угодно — id задач в BullMQ автоинкрементные,
//  то есть перебираются. Утекали результаты чужого SEO-аудита (URL, мета) и
//  вывод learn-check. Плюс неизвестная очередь давала 500 вместо 404.
//
//  Правила доступа по очереди (соответствуют тому, кто эти задачи создаёт):
//    seoAudit    — data.userId (его ставят ВСЕ три места постановки);
//    deploy      — data.projectId → владелец проекта (в payload userId нет,
//                  поэтому проверяем проект);
//    gameRelease — только админ (контент CMS-уровня, data = { releaseId }).
//  Админ видит любую задачу. «Не твоя» задача отвечает как несуществующая —
//  чтобы не подтверждать чужой id.
// -----------------------------------------------------------------------------
const ALLOWED_TASK_QUEUES = new Set(["deploy", "seoAudit", "gameRelease"]);

async function getJobStatusForUser(queueName, jobId, user) {
  if (!ALLOWED_TASK_QUEUES.has(queueName)) return { state: "not_found" };
  const queue = queues[queueName];
  if (!queue) return { state: "not_found" };

  let job;
  try {
    job = await queue.getJob(String(jobId));
  } catch (e) {
    return { state: "not_found" }; // некорректный id — не 500
  }
  if (!job) return { state: "not_found" };

  const data = job.data || {};
  const isAdmin = !!(user && user.role === "admin");
  let allowed = isAdmin;

  if (!allowed && user) {
    if (queueName === "seoAudit") {
      allowed = !!data.userId && String(data.userId) === String(user.id);
    } else if (queueName === "deploy") {
      if (data.projectId) {
        const prisma = require("./db");
        const owned = await prisma.project.findFirst({
          where: { id: data.projectId, ownerId: user.id },
          select: { id: true },
        });
        allowed = !!owned;
      }
    }
    // gameRelease — только админ (allowed уже false)
  }

  if (!allowed) return { state: "not_found" };

  const state = await job.getState();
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

// Выполнить команду агента в worker-песочнице и дождаться результата.
// Возвращает {ok, exitCode, stdout, stderr, timedOut?, error?}.
// Бросает при недоступности worker'а/таймауте ожидания — вызывающий (agentTools)
// превращает это в понятную ошибку для модели.
async function runCommandInSandbox(data, timeoutMs = 25000) {
  const job = await queues.run.add("run", data, {
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: 100,
  });
  return await job.waitUntilFinished(runEvents, timeoutMs);
}

module.exports = { queues, addJob, getJobStatus, getJobStatusForUser, runLearnPython, runCommandInSandbox, connection, QueueEvents };
