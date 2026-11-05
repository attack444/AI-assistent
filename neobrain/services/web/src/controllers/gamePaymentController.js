// =============================================================================
//  Robokassa для игроков 5mb2 (web-версия).
//
//  Один Robokassa-магазин на оба сайта (тот же договор). Различия:
//   - своя таблица game_payments (отдельно от payments для neobrain);
//   - свои success/fail URL (/games/payment/success|fail);
//   - Result URL единый (/api/payments/robokassa/result) — там fallback.
//
//  Схема (как в VK-версии, только в нашей БД):
//    1) игрок нажимает «Донат» → POST /games-api/payments/robokassa/create
//    2) создаём game_payment (pending) + получаем URL Robokassa
//    3) браузер уходит на Robokassa, игрок платит
//    4) Robokassa дёргает Result URL → robokassaResult в paymentController
//    5) там по InvId fallback: если нет в payments — ищем в game_payments
//    6) начисляем жемчуг → GameGrant (consumed=false)
//    7) игра при запуске: GET /games-api/me/grants → забрала → consume
// =============================================================================
const prisma = require("../db");
const config = require("../config");
const robokassa = require("../robokassa");
const audit = require("../utils/audit");
const { recordEvent } = require("../utils/analytics");
const { sendAdminAlert } = require("../notify");

// Защита от двойного начисления: тот же паттерн, что в fulfillPayment.
// Проверяем status, чтобы повторный вебхук не начислил жемчуг дважды.
async function fulfillGamePayment(payment) {
  if (payment.status === "succeeded") return;

  // Диспетчер по типу продукта:
  //   coins_*      — пополнение кошелька 5MB2 кредитов (см. gameWalletController)
  //   donate_*     — донат-паки с жемчугом напрямую в игру (см. gameDonatePacks)
  if (String(payment.productType).startsWith("coins_")) {
    const walletC = require("./gameWalletController");
    return await walletC.fulfillWalletPurchase(payment);
  }

  // Ищем пак в конфиге (донат-паки игр).
  const packs = config.payments.gameDonatePacks || [];
  const pack = packs.find((p) => p.id === payment.productType);
  if (!pack || pack.pearls <= 0) {
    console.error("[game-payment] неизвестный/пустой пак, платёж не закрыт:", payment.id, payment.productType);
    return;
  }

  await prisma.$transaction(async (tx) => {
    // Идемпотентность: только один вебхук может перевести pending → succeeded.
    const updated = await tx.gamePayment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: { status: "succeeded", confirmedAt: new Date() },
    });
    if (!updated.count) return;
    await tx.gameGrant.create({
      data: {
        gameUserId: payment.gameUserId,
        pearls: pack.pearls,
        paymentId: payment.id,
        consumed: false,
      },
    });
  });

  audit.record(null, {
    kind: "payment",
    action: "game_payment_success",
    actorType: "system",
    details: {
      paymentId: payment.id,
      invId: payment.invId,
      productType: payment.productType,
      pearls: pack ? pack.pearls : 0,
      amountRub: String(payment.amountRub),
      gameUserId: payment.gameUserId,
    },
  });

  const who = payment.gameUser
    ? payment.gameUser.displayName || payment.gameUser.email || payment.gameUserId
    : payment.gameUserId;
  sendAdminAlert(
    `🎮 5mb2 донат: ${who} — ${pack ? pack.title : payment.productType} ` +
    `(${pack ? pack.pearls : 0} жемчуга) — ${payment.amountRub} ₽ (InvId ${payment.invId})`
  ).catch(() => {});
}

// Отдельный InvId для игровых платежей. Используем ту же последовательность,
// что для neobrain (robokassa_inv_id_seq) — InvId должен быть уникален в
// рамках всего магазина Robokassa, а не только таблицы.
async function nextInvId() {
  const rows = await prisma.$queryRaw`SELECT nextval('robokassa_inv_id_seq') AS v`;
  return Number(rows[0].v);
}

// POST /games-api/payments/robokassa/create
// Body: { productType: "donate_small" | ... }
async function createCheckout(req, res) {
  if (!config.isRobokassaConfigured()) {
    return res.status(503).json({
      error: "Оплата временно недоступна — платёжный шлюз не настроен.",
    });
  }

  const { productType } = req.body || {};
  const packs = config.payments.gameDonatePacks || [];
  const pack = packs.find((p) => p.id === productType);
  if (!pack) {
    return res.status(400).json({ error: "неизвестный товар" });
  }

  const invId = await nextInvId();

  const payment = await prisma.gamePayment.create({
    data: {
      gameUserId: req.gameUser.id,
      provider: "robokassa",
      invId,
      providerPaymentId: String(invId),
      productType: pack.id,
      productMeta: { pearls: pack.pearls, title: pack.title, priceRub: pack.priceRub },
      amountRub: pack.priceRub,
      status: "pending",
    },
  });

  // shp: Robokassa возвращает их обратно в Result URL — по ним (или по invId)
  // находим, чей это платёж. paymentId — единственный надёжный ключ.
  const shp = { paymentId: payment.id, gameUserId: req.gameUser.id };

  const receiptItems = [
    robokassa.buildReceiptItem({
      name: pack.title,
      sum: pack.priceRub,
      paymentObject: "service",
    }),
  ];

  const base = `${req.protocol}://${req.get("host")}`;
  const successUrl = `${base}/games/payment/success`;
  const failUrl = `${base}/games/payment/fail`;

  const paymentUrl = robokassa.buildPaymentUrl({
    outSum: pack.priceRub,
    invId,
    description: `${pack.title} (Океан 2048, ${pack.pearls} жемчуга)`,
    shp,
    recurring: false,
    receiptItems,
    successUrl,
    failUrl,
    resultUrl: config.robokassa.resultUrl,
  });

  audit.recordAsync(req, {
    kind: "payment",
    action: "game_payment_initiated",
    actorType: "game_user",
    actorId: req.gameUser.id,
    details: {
      paymentId: payment.id,
      invId,
      productType: pack.id,
      pearls: pack.pearls,
      amountRub: pack.priceRub,
    },
  });

  res.json({ ok: true, paymentUrl, invId });
}

// GET /games-api/me/grants — список невыданных начислений (consumed=false).
// Игра при запуске: если что-то есть — добавляет жемчуг в state и зовёт consume.
async function listGrants(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  const grants = await prisma.gameGrant.findMany({
    where: { gameUserId: req.gameUser.id, consumed: false },
    orderBy: { createdAt: "asc" },
    select: { id: true, pearls: true, createdAt: true },
  });
  const total = grants.reduce((s, g) => s + g.pearls, 0);
  res.json({ grants, total });
}

// POST /games-api/me/grants/consume
// Body: { ids: ["uuid1", "uuid2", ...] } — какие именно grant'ы забрали.
// Проверяем, что каждый grant принадлежит текущему игроку (иначе можно
// увести чужой жемчуг).
async function consumeGrants(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, 100) : [];
  if (ids.length === 0) return res.json({ ok: true, consumed: 0, pearls: 0 });

  const rows = await prisma.gameGrant.findMany({
    where: { id: { in: ids }, gameUserId: req.gameUser.id, consumed: false },
    select: { id: true, pearls: true },
  });
  if (rows.length === 0) return res.json({ ok: true, consumed: 0, pearls: 0 });

  const pearlsById = new Map(rows.map((g) => [g.id, g.pearls]));
  let consumed = 0;
  let pearls = 0;
  await prisma.$transaction(async (tx) => {
    // Обновляем по одному с условием consumed:false. Параллельный запрос
    // получит count=0 и не сможет начислить те же жемчужины второй раз.
    for (const id of rows.map((g) => g.id)) {
      const updated = await tx.gameGrant.updateMany({
        where: { id, gameUserId: req.gameUser.id, consumed: false },
        data: { consumed: true, consumedAt: new Date() },
      });
      if (updated.count) {
        consumed += 1;
        pearls += pearlsById.get(id) || 0;
      }
    }
  });

  res.json({ ok: true, consumed, pearls });
}

module.exports = {
  createCheckout,
  listGrants,
  consumeGrants,
  fulfillGamePayment,
};
