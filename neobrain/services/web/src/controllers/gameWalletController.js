// =============================================================================
//  Кошелёк 5MB2 кредитов (₡) для игроков.
//
//  Кредиты — внутренние баллы лояльности. Не платёжное средство, не подлежат
//  возврату в рублях, сгорают при удалении аккаунта. См. /games/credits.
//
//  Пополнение: через Robokassa (пакеты с бонусом + свободная сумма 1:1).
//  Трата: обмен на жемчуг в играх, бусты, скины (обмен — отдельным API).
//
//  Все изменения баланса идут через GameWalletTransaction — история для
//  аудита и разбора инцидентов. Если транзакция откатывается, откатывается
//  и запись в истории (мы всегда внутри prisma.$transaction).
// =============================================================================
const prisma = require("../db");
const achievementsC = require("./achievementsController");
const config = require("../config");
const robokassa = require("../robokassa");
const audit = require("../utils/audit");
const { recordEvent } = require("../utils/analytics");
const { sendAdminAlert } = require("../notify");

// Пакеты кредитов. Часть — с бонусом (лояльность), часть — 1:1.
// Свободное пополнение обрабатывается отдельно (kind=purchase_custom).
// ID пакетов должны совпадать с id в UI игры (donate-web.js / кабинет).
const COIN_PACKS = [
  { id: "coins_start",  coins: 100,  priceRub: 100,  bonus: 0,  title: "100 кредитов" },
  { id: "coins_plus",   coins: 550,  priceRub: 500,  bonus: 10, title: "550 кредитов (+10%)" },
  { id: "coins_pro",    coins: 1800, priceRub: 1500, bonus: 20, title: "1800 кредитов (+20%)" },
  { id: "coins_max",    coins: 6500, priceRub: 5000, bonus: 30, title: "6500 кредитов (+30%)" },
];

function findPack(id) {
  return COIN_PACKS.find((p) => p.id === id) || null;
}

// Ленивая инициализация кошелька. Вызывается при первом запросе баланса
// или перед первым начислением/списанием. Идемпотентна.
async function ensureWallet(gameUserId) {
  let wallet = await prisma.gameWallet.findUnique({ where: { gameUserId } });
  if (wallet) return wallet;
  try {
    wallet = await prisma.gameWallet.create({ data: { gameUserId, balanceCoins: 0 } });
  } catch (e) {
    // Гонка: кто-то параллельно создал — читаем существующий.
    wallet = await prisma.gameWallet.findUnique({ where: { gameUserId } });
  }
  return wallet;
}

// Внутренние функции начисления/списания. ВСЕГДА вызывать внутри
// prisma.$transaction(async (tx) => {...}) — иначе гонка по балансу.
//
// Возвращает { ok, wallet, transaction } или бросает исключение.

// Начислить кредиты. kind — purchase_pack | bonus | refund | admin_adjust.
async function creditCoins(tx, gameUserId, amount, kind, meta = null, paymentId = null) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("creditCoins: amount должен быть > 0");
  }
  const wallet = await tx.gameWallet.upsert({
    where: { gameUserId },
    create: { gameUserId, balanceCoins: amount },
    update: { balanceCoins: { increment: amount } },
  });
  const trx = await tx.gameWalletTransaction.create({
    data: {
      gameUserId, walletId: wallet.id,
      kind, amountCoins: amount, balanceAfter: wallet.balanceCoins,
      paymentId, meta,
    },
  });
  return { wallet, transaction: trx };
}

// Списать кредиты. Возвращает { ok:false, reason:"not_enough" } если баланс
// меньше суммы. kind — exchange_to_pearls | spend.
async function debitCoins(tx, gameUserId, amount, kind, meta = null) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("debitCoins: amount должен быть > 0");
  }
  const wallet = await tx.gameWallet.findUnique({ where: { gameUserId } });
  if (!wallet) return { ok: false, reason: "no_wallet" };
  if (wallet.balanceCoins < amount) {
    return { ok: false, reason: "not_enough", balance: wallet.balanceCoins };
  }
  // Атомарное списание с проверкой: только если баланс всё ещё >= amount.
  // Иначе кто-то параллельно успел списать (race condition).
  const updated = await tx.gameWallet.updateMany({
    where: { gameUserId, balanceCoins: { gte: amount } },
    data: { balanceCoins: { decrement: amount } },
  });
  if (updated.count !== 1) {
    return { ok: false, reason: "race", balance: wallet.balanceCoins };
  }
  const after = await tx.gameWallet.findUnique({ where: { gameUserId } });
  const trx = await tx.gameWalletTransaction.create({
    data: {
      gameUserId, walletId: after.id,
      kind, amountCoins: -amount, balanceAfter: after.balanceCoins,
      meta,
    },
  });
  return { ok: true, wallet: after, transaction: trx };
}

// GET /games-api/me/wallet
// Возвращает баланс + последние 20 операций. Требует gameUser.
async function getBalance(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  await ensureWallet(req.gameUser.id);

  const wallet = await prisma.gameWallet.findUnique({
    where: { gameUserId: req.gameUser.id },
  });
  const transactions = await prisma.gameWalletTransaction.findMany({
    where: { gameUserId: req.gameUser.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true, kind: true, amountCoins: true, balanceAfter: true,
      meta: true, createdAt: true,
    },
  });
  res.json({
    balance: wallet ? wallet.balanceCoins : 0,
    packs: COIN_PACKS.map((p) => ({
      id: p.id, coins: p.coins, priceRub: p.priceRub, bonus: p.bonus, title: p.title,
    })),
    transactions,
  });
}

// POST /games-api/wallet/checkout
// Body: { packId?: "coins_plus", customAmount?: 777 }
// Либо пакет (с бонусом), либо свободная сумма (1:1). Одновременно нельзя.
async function createCheckout(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });
  if (!config.isRobokassaConfigured()) {
    return res.status(503).json({ error: "Оплата временно недоступна." });
  }

  const { packId, customAmount } = req.body || {};
  let coins, amountRub, title, productType, meta = {};

  if (packId) {
    const pack = findPack(packId);
    if (!pack) return res.status(400).json({ error: "неизвестный пакет" });
    coins = pack.coins;
    amountRub = pack.priceRub;
    title = `Пополнение 5MB2 на ${pack.coins} кредитов`;
    productType = pack.id;
    meta = { packId: pack.id, coins: pack.coins, bonus: pack.bonus };
  } else if (customAmount != null) {
    const n = Math.floor(Number(customAmount));
    if (!Number.isFinite(n) || n < 50 || n > 100000) {
      return res.status(400).json({ error: "сумма должна быть от 50 до 100000 ₽" });
    }
    // Свободное пополнение 1:1.
    coins = n;
    amountRub = n;
    title = `Пополнение 5MB2 на ${n} кредитов`;
    productType = "coins_custom";
    meta = { customAmount: n, coins: n };
  } else {
    return res.status(400).json({ error: "укажите packId или customAmount" });
  }

  // InvId из общей последовательности магазина.
  const rows = await prisma.$queryRaw`SELECT nextval('robokassa_inv_id_seq') AS v`;
  const invId = Number(rows[0].v);

  const payment = await prisma.gamePayment.create({
    data: {
      gameUserId: req.gameUser.id,
      provider: "robokassa",
      invId,
      providerPaymentId: String(invId),
      productType,
      productMeta: { ...meta, title },
      amountRub,
      status: "pending",
    },
  });

  const shp = { paymentId: payment.id, gameUserId: req.gameUser.id };
  const receiptItems = [
    robokassa.buildReceiptItem({ name: title, sum: amountRub, paymentObject: "service" }),
  ];

  const base = `${req.protocol}://${req.get("host")}`;
  const successUrl = `${base}/games/payment/success`;
  const failUrl = `${base}/games/payment/fail`;

  const paymentUrl = robokassa.buildPaymentUrl({
    outSum: amountRub,
    invId,
    description: title,
    shp,
    recurring: false,
    receiptItems,
    successUrl, failUrl,
    resultUrl: config.robokassa.resultUrl,
  });

  audit.recordAsync(req, {
    kind: "payment",
    action: "wallet_checkout_created",
    actorType: "game_user",
    actorId: req.gameUser.id,
    details: { paymentId: payment.id, invId, productType, coins, amountRub },
  });

  res.json({ ok: true, paymentUrl, invId, coins });
}

// Начисление кредитов после успешной оплаты Robokassa.
// Вызывается из gamePaymentController.fulfillGamePayment для productType,
// начинающихся с "coins_". Идемпотентно: повторный вызов при status=succeeded
// ничего не сделает (проверка внутри).
async function fulfillWalletPurchase(payment) {
  if (payment.status === "succeeded") return;

  const meta = payment.productMeta || {};
  const coins = Number(meta.coins) || 0;
  if (coins <= 0) {
    console.error("[wallet] fulfillWalletPurchase: coins=0", { paymentId: payment.id });
    return;
  }

  let walletAfter = null;
  await prisma.$transaction(async (tx) => {
    const updated = await tx.gamePayment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: { status: "succeeded", confirmedAt: new Date() },
    });
    if (!updated.count) return;
    const kind = meta.packId ? "purchase_pack" : "purchase_custom";
    const res = await creditCoins(tx, payment.gameUserId, coins, kind,
      { packId: meta.packId || null, customAmount: meta.customAmount || null, title: meta.title || null },
      payment.id);
    walletAfter = res.wallet;
  });

  audit.record(null, {
    kind: "payment",
    action: "wallet_purchase_success",
    actorType: "system",
    details: {
      paymentId: payment.id,
      invId: payment.invId,
      productType: payment.productType,
      coins,
      amountRub: String(payment.amountRub),
      gameUserId: payment.gameUserId,
    },
  });

  const who = payment.gameUser
    ? payment.gameUser.displayName || payment.gameUser.email || payment.gameUserId
    : payment.gameUserId;
  sendAdminAlert(
    `💰 5MB2 кредиты: ${who} — ${meta.title || payment.productType} ` +
    `(+${coins} ₡ за ${payment.amountRub} ₽, InvId ${payment.invId})`
  ).catch(() => {});

  recordEvent(null, null, "wallet_purchase_success", { coins, productType: payment.productType });
  return { ok: true, coins, balance: walletAfter ? walletAfter.balanceCoins : null };
}

// GET /games-api/me/referral
// Возвращает ссылку для шаринга + статистику (сколько друзей, сколько заработано).
async function getReferral(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });

  // Lazy-init: если referralCode нет (старые аккаунты) — создаём.
  let user = req.gameUser;
  if (!user.referralCode) {
    const gameReferral = require("../utils/game-referral");
    const code = await gameReferral.generateUniqueCode();
    user = await prisma.gameUser.update({
      where: { id: user.id },
      data: { referralCode: code },
    });
  }

  const base = `${req.protocol}://${req.get("host")}`;
  const url = `${base}/games/login?ref=${user.referralCode}`;

  // Сколько бонусов получено по рефералке (из истории транзакций).
  const bonusSum = await prisma.gameWalletTransaction.aggregate({
    where: {
      gameUserId: user.id,
      kind: "bonus",
      meta: { path: ["reason"], equals: "referral_signup" },
    },
    _sum: { amountCoins: true },
  });

  res.json({
    code: user.referralCode,
    url,
    count: user.referralCount || 0,
    earnedCoins: bonusSum._sum.amountCoins || 0,
    bonusPerFriend: 100,
  });
}

module.exports = { getReferral, 
  COIN_PACKS,
  findPack,
  ensureWallet,
  creditCoins,
  debitCoins,
  getBalance,
  createCheckout,
  fulfillWalletPurchase,
};

// =============================================================================
//  Обмен кредитов на жемчуг внутри игры.
//
//  Курс: 1 ₡ = 10 🦪. Константы ниже — если будем менять, меняем здесь.
//  Одна транзакция: списываем кредиты + создаём GameGrant с жемчугом.
//  Игра забирает жемчуг при следующем старте (как после доната).
// =============================================================================
const COINS_TO_PEARLS_RATE = 10;   // 1 ₡ = 10 🦪
const MIN_EXCHANGE_COINS = 10;     // минимум 10 ₡ за раз (иначе спам)
const MAX_EXCHANGE_COINS = 100_000;

// POST /games-api/wallet/exchange
// Body: { coins: 100 }
async function exchangeToPearls(req, res) {
  if (!req.gameUser) return res.status(401).json({ error: "нужен вход" });

  const coins = Math.floor(Number(req.body && req.body.coins));
  if (!Number.isFinite(coins) || coins < MIN_EXCHANGE_COINS || coins > MAX_EXCHANGE_COINS) {
    return res.status(400).json({ error: `сумма обмена: от ${MIN_EXCHANGE_COINS} до ${MAX_EXCHANGE_COINS} ₡` });
  }

  const pearls = coins * COINS_TO_PEARLS_RATE;

  let walletAfter = null;
  let grant = null;
  try {
    await prisma.$transaction(async (tx) => {
      const debit = await debitCoins(tx, req.gameUser.id, coins, "exchange_to_pearls",
        { pearls, rate: COINS_TO_PEARLS_RATE });
      if (!debit.ok) {
        const err = new Error(
          debit.reason === "not_enough" ? "недостаточно кредитов" : "не удалось списать"
        );
        err.code = debit.reason;
        throw err;
      }
      walletAfter = debit.wallet;
      grant = await tx.gameGrant.create({
        data: {
          gameUserId: req.gameUser.id,
          pearls,
          paymentId: null,
          consumed: false,
        },
      });
    });
  } catch (e) {
    if (e.code === "not_enough") {
      return res.status(400).json({ error: "недостаточно кредитов", balance: walletAfter });
    }
    console.error("[wallet] exchange error:", e.message);
    return res.status(500).json({ error: "ошибка обмена" });
  }

  // Достижение за первый обмен
  achievementsC.checkExchangeAchievement(req.gameUser.id).catch(console.error);

  audit.recordAsync(req, {
    kind: "payment",
    action: "wallet_exchange_to_pearls",
    actorType: "game_user",
    actorId: req.gameUser.id,
    details: { coins, pearls, rate: COINS_TO_PEARLS_RATE, grantId: grant.id },
  });

  res.json({
    ok: true,
    exchanged: coins,
    pearls,
    balance: walletAfter.balanceCoins,
    grantId: grant.id,
  });
}

module.exports.exchangeToPearls = exchangeToPearls;
