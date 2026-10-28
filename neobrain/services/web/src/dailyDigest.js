// =============================================================================
//  Ежедневная сводка для админа (VK): пользователи, сайты, деплои, деньги,
//  токены, визиты, очередь. Запуск в 09:00 МСК; можно вызвать вручную из API.
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");
const { queues } = require("./queue");
const { sendAdminAlert } = require("./notify");

const DAY = 24 * 60 * 60 * 1000;

function mskDate() {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

async function buildDigest() {
  const since = new Date(Date.now() - DAY);

  const [newUsers, newProjects, deploys, deployErrors, payments, tokens, visits] = await Promise.all([
    prisma.user.count({ where: { createdAt: { gte: since } } }).catch(() => 0),
    prisma.project.count({ where: { createdAt: { gte: since } } }).catch(() => 0),
    prisma.deployLog.count({ where: { createdAt: { gte: since }, status: "success" } }).catch(() => 0),
    prisma.deployLog.count({ where: { createdAt: { gte: since }, status: "error" } }).catch(() => 0),
    prisma.payment.aggregate({
      where: { createdAt: { gte: since }, status: "succeeded" },
      _sum: { amountRub: true },
      _count: { _all: true },
    }).catch(() => ({ _sum: {}, _count: {} })),
    prisma.tokenLog.aggregate({ where: { createdAt: { gte: since } }, _sum: { costRub: true } }).catch(() => ({ _sum: {} })),
    prisma.projectVisit.count({ where: { createdAt: { gte: since } } }).catch(() => 0),
  ]);

  let q = null;
  try { q = await queues.deploy.getJobCounts("waiting", "active", "failed"); } catch (e) { /* ignore */ }

  const paySum = Number(payments._sum.amountRub || 0);
  const payCount = payments._count._all || 0;
  const tokenSum = Number(tokens._sum.costRub || 0);

  return [
    `📊 NeoBrain за 24 ч (${mskDate()})`,
    `👥 Новых: ${newUsers} · сайтов: ${newProjects}`,
    `🚀 Деплои: ${deploys} ок · ${deployErrors} ошибок`,
    `💳 Платежи: ${paySum.toFixed(2)} ₽ (${payCount} шт)`,
    `🧠 Токены: ${tokenSum.toFixed(2)} ₽`,
    `👀 Визиты: ${visits}`,
    q ? `📬 Очередь: ждёт ${q.waiting || 0} · в работе ${q.active || 0} · упало ${q.failed || 0}` : "",
  ].filter(Boolean).join("\n");
}

async function runDigest({ send = false } = {}) {
  const text = await buildDigest();
  if (send) await sendAdminAlert(text).catch(() => {});
  return { ok: true, sent: !!send, text };
}

function start() {
  if (process.env.NODE_ENV === "test") return;
  setInterval(async () => {
    try {
      const now = new Date(Date.now() + 3 * 3600 * 1000); // МСК
      if (now.getUTCHours() !== 9 || now.getUTCMinutes() > 9) return;
      const day = mskDate();
      const first = await redis.set("digest:sent:" + day, "1", "EX", 86400, "NX");
      if (first === "OK") await runDigest({ send: true });
    } catch (e) {
      console.error("[digest]", e.message);
    }
  }, 5 * 60 * 1000);
}

module.exports = { buildDigest, runDigest, start };
