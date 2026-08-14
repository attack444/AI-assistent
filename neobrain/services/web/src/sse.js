// =============================================================================
//  Хелпер Server-Sent Events (SSE) — стрим событий агента в браузер в реальном
//  времени. Подписываемся на Redis-канал agent:events:<genId> (его наполняет
//  worker) и пушим клиенту. Плюс сначала отдаём backlog из БД (реплей).
// =============================================================================
const IORedis = require("ioredis");
const config = require("./config");
const prisma = require("./db");

async function streamGeneration(req, res, generationId) {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // отключить буферизацию nginx
  });
  res.flushHeaders?.();

  const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);

  // 1) Реплей уже записанных событий (если подключились не с самого начала).
  const backlog = await prisma.agentEvent.findMany({
    where: { generationId },
    orderBy: { seq: "asc" },
  });
  let lastSeq = 0;
  for (const e of backlog) {
    send({ seq: e.seq, type: e.type, role: e.role, payload: e.payload });
    lastSeq = e.seq;
  }

  // Если генерация уже завершена — закрываем поток.
  const gen = await prisma.generation.findUnique({ where: { id: generationId } });
  if (gen && ["done", "failed", "canceled"].includes(gen.status)) {
    send({ type: "end", payload: { status: gen.status } });
    return res.end();
  }

  // 2) Живой стрим из Redis pub/sub.
  const sub = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
  await sub.subscribe(`agent:events:${generationId}`);
  sub.on("message", (_ch, msg) => {
    try {
      const ev = JSON.parse(msg);
      if (ev.seq && ev.seq <= lastSeq) return; // без дублей с backlog
      send(ev);
      if (ev.type === "done" || ev.type === "error") {
        send({ type: "end", payload: {} });
        cleanup();
      }
    } catch {}
  });

  const ping = setInterval(() => res.write(": ping\n\n"), 15000); // keep-alive
  function cleanup() {
    clearInterval(ping);
    sub.unsubscribe().catch(() => {});
    sub.quit().catch(() => {});
    res.end();
  }
  req.on("close", cleanup);
}

module.exports = { streamGeneration };
