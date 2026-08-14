// =============================================================================
//  BullMQ-воркер очереди "agent-build": запускает автономного инженера.
//  Поток: статус running → runtime → граф (generate/verify/reflect) →
//  сохранить артефакты и стоимость → статус done/failed.
// =============================================================================
const { Worker } = require("bullmq");
const IORedis = require("ioredis");
const { PrismaClient } = require("@prisma/client");

const { createRuntime } = require("../agent-core/runtime");
const { makeEmitter } = require("../agent-core/events");
const { runBuild } = require("../agent-core/graph");

function start() {
  const prisma = new PrismaClient();
  const url = process.env.REDIS_URL || "redis://127.0.0.1:6379";
  const connection = new IORedis(url, { maxRetriesPerRequest: null });
  const redisPub = new IORedis(url, { maxRetriesPerRequest: null });

  const worker = new Worker(
    "agent-build",
    async (job) => {
      const { generationId, prompt, kind, userId } = job.data;
      const emit = makeEmitter({ prisma, redisPub, generationId });

      await prisma.generation.update({ where: { id: generationId }, data: { status: "running" } });

      const { runtime, kind: rtKind } = await createRuntime(generationId);
      await prisma.generation.update({ where: { id: generationId }, data: { runtime: rtKind } });

      let result;
      try {
        result = await runBuild({ prompt, kind, runtime, emit });

        // Сохраняем артефакты (файлы результата).
        const files = await runtime.listFiles();
        await prisma.artifact.deleteMany({ where: { generationId } });
        for (const f of files) {
          await prisma.artifact.create({ data: { generationId, path: f.path, bytes: f.bytes } });
        }

        // Логируем расход токенов (экономика — как у остальных задач).
        if (result.costRub > 0) {
          await prisma.tokenLog.create({
            data: { userId: userId || null, taskType: "build", model: "build", costRub: result.costRub, cached: false },
          });
          if (userId) {
            await prisma.user.update({ where: { id: userId }, data: { balanceRub: { decrement: result.costRub } } }).catch(() => {});
          }
        }

        await prisma.generation.update({
          where: { id: generationId },
          data: {
            status: result.ok ? "done" : "failed",
            previewPath: result.ok ? "index.html" : null,
            costRub: result.costRub,
            error: result.ok ? null : "verify не прошёл за лимит шагов",
          },
        });
      } catch (err) {
        await emit("error", "agent", { message: err.message });
        await prisma.generation.update({
          where: { id: generationId },
          data: { status: "failed", error: err.message },
        });
        throw err;
      } finally {
        await runtime.dispose();
      }

      return { ok: result?.ok, files: (result?.files || []).map((f) => f.path), costRub: result?.costRub };
    },
    { connection, concurrency: 2 }
  );

  worker.on("failed", (job, err) => console.error("[agent-build] упала", job?.id, err.message));
  console.log("[worker] agent-build запущен (RUNTIME=" + (process.env.RUNTIME || "local") + ")");
  return worker;
}

module.exports = { start };
