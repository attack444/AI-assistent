// =============================================================================
//  Сторож очереди деплоя: если задачи копятся или самая старая ждёт > 10 минут,
//  шлём алерт админу (VK) не чаще раза в 30 минут. Запускается из index.js.
// =============================================================================
const { queues } = require("./queue");
const redis = require("./redis");
const { sendAdminAlert } = require("./notify");

const WAIT_ALERT_MS = 10 * 60 * 1000;
const THROTTLE_SEC = 30 * 60;
let started = false;

async function snapshot() {
  const q = queues.deploy;
  const counts = await q.getJobCounts("waiting", "active", "delayed", "failed");
  let oldestWaitingMs = 0;
  try {
    const waiting = await q.getWaiting(0, 0); // ascending: самая старая первой
    if (waiting.length) oldestWaitingMs = Date.now() - Number(waiting[0].timestamp || Date.now());
  } catch (e) { /* ignore */ }
  return { ...counts, oldestWaitingMs };
}

async function check() {
  const s = await snapshot();
  const stuck = s.waiting >= 10 || (s.waiting > 0 && s.oldestWaitingMs > WAIT_ALERT_MS);
  if (!stuck) return { ok: true, ...s, stuck: false };
  const key = "alert:deploy-queue";
  const ok = await redis.set(key, "1", "EX", THROTTLE_SEC, "NX").catch(() => null);
  if (ok === "OK") {
    await sendAdminAlert(
      `⏳ Очередь деплоя: waiting=${s.waiting}, active=${s.active}, старейшая ждёт ${Math.round(s.oldestWaitingMs / 60000)} мин.`
    ).catch(() => {});
  }
  return { ok: true, ...s, stuck: true };
}

function start() {
  if (started || process.env.NODE_ENV === "test") return;
  started = true;
  setTimeout(() => check().catch((e) => console.error("[queue-watchdog]", e.message)), 60 * 1000);
  setInterval(() => check().catch((e) => console.error("[queue-watchdog]", e.message)), 5 * 60 * 1000);
}

module.exports = { check, start, snapshot };
