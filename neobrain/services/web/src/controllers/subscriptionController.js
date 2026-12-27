// =============================================================================
//  ПОДПИСКИ клиентов. Активация после оплаты — Robokassa (paymentController)
//  или вручную админом через grant().
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { sendAdminAlert } = require("../notify");

const PLAN_DURATION_DAYS = { starter: 30, pro: 30 };
const PLAN_LABEL_RU = { free: "Free", starter: "Starter", pro: "Pro" };
// Ориентировочные цены — совпадают с /neobrain/plans (реальный биллинг по
// каждому клиенту пока ручной, платёжного шлюза нет).
const PLAN_PRICE_RUB = { starter: 490, pro: 1490 };
const DAY_MS = 24 * 60 * 60 * 1000;

// Собственный статус (кабинет клиента).
async function myStatus(req, res) {
  const sub = await prisma.subscription.findUnique({ where: { userId: req.user.id } });
  res.json({ subscription: sub || { plan: "free", status: "inactive", expiresAt: null } });
}

async function activate(userId, plan, days, db = prisma) {
  const now = new Date();
  if (plan === "free") {
    return db.subscription.upsert({
      where: { userId },
      update: { plan: "free", status: "inactive", startedAt: null, expiresAt: null },
      create: { userId, plan: "free", status: "inactive" },
    });
  }
  const durationDays = days || PLAN_DURATION_DAYS[plan] || 30;
  // Продление во время активного периода добавляет дни к остатку, а не сбрасывает его.
  const current = await db.subscription.findUnique({ where: { userId } });
  const activeUntil = current && current.status === "active" && current.expiresAt
    ? new Date(current.expiresAt)
    : null;
  const base = activeUntil && activeUntil.getTime() > now.getTime() ? activeUntil : now;
  const expiresAt = new Date(base.getTime() + durationDays * DAY_MS);
  return db.subscription.upsert({
    where: { userId },
    update: { plan, status: "active", startedAt: current?.startedAt || now, expiresAt },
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
  // E6: регистро-независимый поиск (email может быть в любом регистре).
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });
  if (!user) return res.status(404).json({ error: "пользователь не найден" });

  const sub = await activate(user.id, plan, days);

  if (plan !== "free") {
    const priceRub = PLAN_PRICE_RUB[plan] || 0;
    await prisma.payment.create({
      data: {
        subscriptionId: sub.id,
        provider: "manual",
        amountRub: priceRub,
        status: "succeeded",
        confirmedAt: new Date(),
      },
    });
    // Пока платёжного шлюза нет, "покупка" оформляется вручную здесь
    // (после того как клиент оплатил вне сайта) — это тот же момент,
    // когда должен прилетать алерт "новая оплата". Как появится реальный
    // вебхук — он вызовет тот же activate() и уведомление сработает
    // так же, без правок этого файла.
    await sendAdminAlert(
      `🔥 Новая оплата: пользователь ${user.displayName || user.email} купил тариф ${PLAN_LABEL_RU[plan] || plan} за ${priceRub} ₽!`
    );
  }
  res.json({ ok: true, subscription: sub });
}

// Список подписок для админки. Плюс атрибуция рекламы (utmSource/…/referrer),
// чтобы видеть, какая кампания привела платящего пользователя.
async function list(req, res) {
  const subs = await prisma.subscription.findMany({
    include: { user: { select: { email: true, displayName: true, utmSource: true, utmMedium: true, utmCampaign: true, utmTerm: true, utmContent: true, firstReferrer: true } } },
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

// Для middleware/chatQuota.js: план активной ПЛАТНОЙ подписки ("starter"/
// "pro") или null (гость/не подписан/просрочен/тариф free) — используется,
// чтобы решить, к какому уровню лимита ИИ-чата отнести запрос.
async function getActivePlan(userId) {
  const sub = await prisma.subscription.findUnique({ where: { userId } });
  if (!sub || sub.status !== "active" || sub.plan === "free") return null;
  if (sub.expiresAt && sub.expiresAt.getTime() < Date.now()) return null;
  return sub.plan;
}

module.exports = { myStatus, grant, list, isActive, getActivePlan, activate, grantSchema, PLAN_PRICE_RUB };
