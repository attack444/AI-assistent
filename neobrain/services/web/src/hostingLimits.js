// =============================================================================
//  Тарифы хостинга: лимиты сайтов и диска. Один источник правды для
//  projectController (создание сайта, загрузка ZIP) и UI.
// =============================================================================
const prisma = require("./db");

const GB = 1024 * 1024 * 1024;

const PLANS = {
  free: { key: "free", name: "Старт", sites: 1, diskBytes: 1 * GB, trafficBytes: 5 * GB, priceRub: 0 },
  starter: { key: "starter", name: "Профи", sites: 5, diskBytes: 10 * GB, trafficBytes: 50 * GB, priceRub: 490 },
  pro: { key: "pro", name: "Агентство", sites: 25, diskBytes: 50 * GB, trafficBytes: 200 * GB, priceRub: 1490 },
};

// Эффективный тариф: активная подписка и не истекла, иначе Старт.
async function effectivePlan(userId) {
  try {
    const sub = await prisma.subscription.findUnique({ where: { userId } });
    if (sub && sub.status === "active" && (!sub.expiresAt || new Date(sub.expiresAt).getTime() > Date.now())) {
      return PLANS[sub.plan] || PLANS.free;
    }
  } catch (e) { /* fallback free */ }
  return PLANS.free;
}

module.exports = { PLANS, GB, effectivePlan };
