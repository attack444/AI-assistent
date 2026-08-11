// =============================================================================
//  ПОДПИСКИ клиентов. Платёжный шлюз пока НЕ подключён (провайдер не выбран
//  владельцем) — статус подписки меняет только админ вручную через эти же
//  функции. Когда шлюз появится, вебхук оплаты будет вызывать activate()
//  так же, как это сейчас делает ручной grant().
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");

const PLAN_DURATION_DAYS = { starter: 30, pro: 30 };
const DAY_MS = 24 * 60 * 60 * 1000;

// Собственный статус (кабинет клиента).
async function myStatus(req, res) {
  const sub = await prisma.subscription.findUnique({ where: { userId: req.user.id } });
  res.json({ subscription: sub || { plan: "free", status: "inactive", expiresAt: null } });
}

async function activate(userId, plan, days) {
  const now = new Date();
  if (plan === "free") {
    return prisma.subscription.upsert({
      where: { userId },
      update: { plan: "free", status: "inactive", startedAt: null, expiresAt: null },
      create: { userId, plan: "free", status: "inactive" },
    });
  }
  const durationDays = days || PLAN_DURATION_DAYS[plan] || 30;
  const expiresAt = new Date(now.getTime() + durationDays * DAY_MS);
  return prisma.subscription.upsert({
    where: { userId },
    update: { plan, status: "active", startedAt: now, expiresAt },
    create: { userId, plan, status: "active", startedAt: now, expiresAt },
  });
}

// --- Админ: выдать/продлить подписку вручную (пока нет платёжного шлюза) ---
const grantSchema = z.object({
  email: z.string().email(),
  plan: z.enum(["free", "starter", "pro"]),
  days: z.coerce.number().int().min(1).max(365).optional(),
});

async function grant(req, res) {
  const { email, plan, days } = req.body;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return res.status(404).json({ error: "пользователь не найден" });

  const sub = await activate(user.id, plan, days);

  if (plan !== "free") {
    await prisma.payment.create({
      data: {
        subscriptionId: sub.id,
        provider: "manual",
        amountRub: 0,
        status: "succeeded",
        confirmedAt: new Date(),
      },
    });
  }
  res.json({ ok: true, subscription: sub });
}

// Список подписок для админки.
async function list(req, res) {
  const subs = await prisma.subscription.findMany({
    include: { user: { select: { email: true, displayName: true } } },
    orderBy: { updatedAt: "desc" },
    take: 300,
  });
  res.json({ subscriptions: subs });
}

// Помощник для гейтинга функций по подписке — не подключён к существующим
// requireAuth/enforceQuota (они работают через баланс и уже протестированы),
// доступен для будущего использования, когда появится реальная оплата.
async function isActive(userId) {
  const sub = await prisma.subscription.findUnique({ where: { userId } });
  if (!sub || sub.status !== "active") return false;
  if (sub.expiresAt && sub.expiresAt.getTime() < Date.now()) return false;
  return true;
}

module.exports = { myStatus, grant, list, isActive, activate, grantSchema };
