// =============================================================================
//  Durable Agent Runtime: события задачи.
//
//  PostgreSQL — источник истины, Redis Stream — транспорт для WebSocket.
//  Событие всегда сначала пишется в БД, затем (best-effort) в Stream.
//  Потеря Redis не теряет историю; reconnect читает events?after=<id>.
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");

const STREAM_PREFIX = "agent:events:";
const MAX_STREAM_LEN = 2000;

function streamKey(taskId) {
  return `${STREAM_PREFIX}${taskId}`;
}

async function appendTaskEvent({ taskId, userId, type, payload = {} }) {
  if (!taskId || !type) return null;
  const safe = JSON.parse(JSON.stringify(payload || {}));
  if (typeof safe.text === "string") safe.text = safe.text.slice(0, 500);
  delete safe.apiKey;
  delete safe.token;
  delete safe.secret;

  let event;
  try {
    event = await prisma.$transaction(async (tx) => {
      const task = await tx.agentTask.findFirst({
        where: userId ? { id: taskId, userId } : { id: taskId },
        select: { terminalLogs: true },
      });
      if (!task) return null;
      if (safe.text) {
        const old = Array.isArray(task.terminalLogs) ? task.terminalLogs : [];
        const next = old.concat({ at: new Date().toISOString(), text: safe.text }).slice(-250);
        await tx.agentTask.update({ where: { id: taskId }, data: { terminalLogs: next } });
      }
      return tx.agentTaskEvent.create({
        data: { taskId, type, payload: safe },
      });
    });
  } catch (err) {
    console.error("[agent-events] DB write failed:", err.message);
    return null;
  }

  // Stream — вторичный транспорт. Ошибка Redis не должна ронять агента.
  if (!event) return null;
  try {
    const wire = { id: event.id, type: event.type, taskId, at: event.createdAt.toISOString(), ...safe };
    await redis.xadd(
      streamKey(taskId),
      "MAXLEN", "~", String(MAX_STREAM_LEN),
      "*",
      "event", JSON.stringify(wire)
    );
    await redis.expire(streamKey(taskId), 60 * 60 * 24 * 7).catch(() => {});
  } catch (err) {
    console.error("[agent-events] Redis publish failed:", err.message);
  }

  return event;
}

async function listTaskEvents(taskId, userId, after = 0, limit = 500) {
  const task = await prisma.agentTask.findFirst({
    where: { id: taskId, OR: [{ userId }, { billingUserId: userId }] },
    select: { id: true },
  });
  if (!task) return null;
  const rows = await prisma.agentTaskEvent.findMany({
    where: { taskId, id: { gt: Number(after) || 0 } },
    orderBy: { id: "asc" },
    take: Math.min(Math.max(Number(limit) || 500, 1), 1000),
  });
  return rows.map((e) => ({
    id: e.id,
    type: e.type,
    at: e.createdAt.toISOString(),
    ...(e.payload && typeof e.payload === "object" ? e.payload : {}),
  }));
}

module.exports = { appendTaskEvent, listTaskEvents, streamKey, STREAM_PREFIX };
