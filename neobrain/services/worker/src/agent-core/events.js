// =============================================================================
//  Append-only лог событий агента (паттерн OpenHands EventStream).
//  Каждое событие: (1) пишем в БД agent_events (реплей/аудит), (2) публикуем в
//  Redis-канал agent:events:<genId> — web-сервис стримит это в UI по SSE.
// =============================================================================
const REDIS_CHANNEL = (genId) => `agent:events:${genId}`;

function makeEmitter({ prisma, redisPub, generationId }) {
  let seq = 0;
  return async function emit(type, role, payload) {
    seq += 1;
    const ev = { seq, type, role: role || null, payload: payload || {} };
    // 1) durable-запись
    await prisma.agentEvent.create({
      data: { generationId, seq, type, role: ev.role, payload: ev.payload },
    });
    // 2) стрим подписчикам (web SSE)
    await redisPub.publish(REDIS_CHANNEL(generationId), JSON.stringify(ev));
    return ev;
  };
}

module.exports = { makeEmitter, REDIS_CHANNEL };
