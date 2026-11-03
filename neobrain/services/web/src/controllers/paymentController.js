// =============================================================================
//  Оплата через Robokassa: создание счёта, Result URL, страницы успеха/ошибки.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const config = require("../config");
const gamePaymentC = require("./gamePaymentController");
const audit = require("../utils/audit");
const robokassa = require("../robokassa");
const subC = require("./subscriptionController");
const billingLedger = require("../billingLedger");
const { sendAdminAlert } = require("../notify");
const { recordEvent } = require("../utils/analytics");

const PRODUCT_LABELS = {
  subscription_starter: "Подписка NeoBrain Starter (30 дней)",
  subscription_pro: "Подписка NeoBrain Pro (30 дней)",
  subscription_starter_year: "Подписка NeoBrain Starter (12 месяцев)",
  subscription_pro_year: "Подписка NeoBrain Pro (12 месяцев)",
  education_support: "Добровольная поддержка образовательного проекта NeoBrain Learn",
  asset_source: "Исходный код игры 5MB2 GAMES",
  balance_topup: "Пополнение баланса NeoBrain",
  hosting_starter: "Хостинг NeoBrain Профи (30 дней)",
  hosting_agency: "Хостинг NeoBrain Агентство (30 дней)",
  // Годовые варианты хостинга. Без них при period=year описание падало в
  // месячную метку: человек платил за год (14 304 ₽), а в счёте Робокассы
  // читал «Агентство (30 дней)». Это подрывает доверие в момент оплаты.
  hosting_starter_year: "Хостинг NeoBrain Профи (12 месяцев)",
  hosting_agency_year: "Хостинг NeoBrain Агентство (12 месяцев)",
};

// Годовая оплата: 12 месяцев со скидкой 20% (разовый платёж, без автопродления).
const YEAR_DISCOUNT = 0.8;
const YEAR_DURATION_DAYS = 365;

const createSchema = z.object({
  product: z.enum([
    "subscription_starter",
    "subscription_pro",
    "education_support",
    "asset_source",
    "balance_topup",
    // Хостинг больше не продаётся (2026-10-31): NeoBrain — IDE с ИИ-агентом,
    // SEO и обучением. Продукты hosting_* убраны из допустимых, чтобы их
    // нельзя было купить даже прямым запросом к API. Метки в PRODUCT_LABELS
    // оставлены: по ним отображается история уже совершённых платежей.
  ]),
  amountRub: z.coerce.number().positive().max(500000).optional(),
  gameSlug: z.string().min(1).max(80).optional(),
  site: z.enum(["neobrain", "games"]).optional(),
  period: z.enum(["month", "year"]).optional(),
});

async function nextInvId() {
  const rows = await prisma.$queryRaw`SELECT nextval('robokassa_inv_id_seq') AS v`;
  return Number(rows[0].v);
}

async function ensureUserSubscription(userId) {
  return prisma.subscription.upsert({
    where: { userId },
    update: {},
    create: { userId, plan: "free", status: "inactive" },
  });
}

function resolveProduct(product, body) {
  const meta = {};
  let amountRub = 0;
  let paymentObject = "service";
  let recurring = false;
  const period = body.period === "year" ? "year" : "month";

  if (product === "subscription_starter") {
    amountRub = subC.PLAN_PRICE_RUB.starter;
    meta.plan = "starter";
    recurring = true;
  } else if (product === "subscription_pro") {
    amountRub = subC.PLAN_PRICE_RUB.pro;
    meta.plan = "pro";
    recurring = true;
  } else if (product === "education_support") {
    const allowed = config.payments.educationAmountsRub;
    const pick = body.amountRub;
    if (!pick || !allowed.includes(pick)) {
      return { error: `Укажите сумму: ${allowed.join(", ")} ₽` };
    }
    amountRub = pick;
    meta.amountRub = pick;
    paymentObject = "service";
    meta.voluntary = true;
  } else if (product === "asset_source") {
    amountRub = config.payments.assetSourcePriceRub;
    if (!body.gameSlug) return { error: "Укажите игру (gameSlug)" };
    meta.gameSlug = body.gameSlug;
    paymentObject = "intellectual_activity";
  } else if (product === "hosting_starter" || product === "hosting_agency") {
    const isAgency = product === "hosting_agency";
    amountRub = isAgency ? subC.PLAN_PRICE_RUB.pro : subC.PLAN_PRICE_RUB.starter;
    meta.plan = isAgency ? "pro" : "starter";
    meta.hosting = true;
    meta.period = "month";
    meta.durationDays = 30;
    // ⚠️ description здесь ставить НЕЛЬЗЯ: он объявлен ниже через `let`
    // (см. «Год: 12 × цена…»), и обращение до объявления — TDZ-ReferenceError.
    // Раньше тут была строка `description = isAgency ? … : …`, из-за чего
    // покупка «Профи»/«Агентство» падала с 500 на самом дорогом CTA.
    // Нужная метка и так подставится ниже из PRODUCT_LABELS[product].
    paymentObject = "service";
  } else if (product === "balance_topup") {
    // Любая сумма: 100…50 000 ₽. Никаких бонусов и подписок — 1:1 на баланс.
    const pick = Math.round(Number(body.amountRub));
    if (!Number.isFinite(pick) || pick < 100 || pick > 50000) {
      return { error: "Сумма пополнения — от 100 до 50 000 ₽" };
    }
    amountRub = pick;
    meta.topup = true;
    paymentObject = "service";
  }

  // Год: 12 × цена со скидкой 20%, разовый платёж без автопродления.
  let description = PRODUCT_LABELS[product] || product;
  if (meta.plan && period === "year") {
    amountRub = Math.round(amountRub * 12 * YEAR_DISCOUNT);
    meta.period = "year";
    meta.durationDays = YEAR_DURATION_DAYS;
    recurring = false;
    description = PRODUCT_LABELS[`${product}_year`] || description;
    // Страховка на будущее: если у нового продукта нет годовой метки, нельзя
    // показывать «(30 дней)» в счёте при сумме за 12 месяцев.
    if (!/12\s*мес/.test(description)) description = description.replace("(30 дней)", "(12 месяцев)");
  } else if (meta.plan) {
    meta.period = "month";
    meta.durationDays = 30;
  }

  return {
    amountRub,
    productType:
      product === "education_support"
        ? "education_support"
        : product === "asset_source"
          ? "asset_source"
          : product === "balance_topup"
            ? "balance_topup"
            : "subscription",
    meta,
    paymentObject,
    recurring,
    description,
    productKey: product,
  };
}

async function createCheckout(req, res) {
  if (!config.isRobokassaConfigured()) {
    return res.status(503).json({
      error:
        "Оплата картой временно недоступна — платёжный шлюз не настроен. Напишите на hello@neobrain.site",
    });
  }

  const { product, amountRub, gameSlug, period } = req.body;
  const resolved = resolveProduct(product, { amountRub, gameSlug, period });
  if (resolved.error) return res.status(400).json({ error: resolved.error });

  const sub = await ensureUserSubscription(req.user.id);
  const invId = await nextInvId();

  const payment = await prisma.payment.create({
    data: {
      subscriptionId: sub.id,
      provider: "robokassa",
      invId,
      providerPaymentId: String(invId),
      productType: resolved.productType,
      productMeta: { ...resolved.meta, productKey: resolved.productKey },
      amountRub: resolved.amountRub,
      status: "pending",
    },
  });

  audit.recordAsync(req, {
    kind: "payment",
    action: "payment_initiated",
    actorType: "user",
    actorId: req.user.id,
    details: {
      paymentId: payment.id,
      invId,
      productType: resolved.productType,
      amountRub: resolved.amountRub,
    },
  });

  const shp = { paymentId: payment.id, userId: req.user.id };
  const receiptItems = [
    robokassa.buildReceiptItem({
      name: resolved.description,
      sum: resolved.amountRub,
      paymentObject: resolved.paymentObject,
    }),
  ];

  // За nginx req.protocol=http, req.get("host")=neobrain.site → SuccessURL
  // был бы "http://neobrain.site/..." (301→https, лишний хоп + ломает
  // подпись на некоторых редиректах). Фиксируем через PUBLIC_URL из env.
  const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
  const siteParam =
    req.body.site === "games" || (req.get("host") || "").includes("5mb2") ? "games" : "neobrain";
  const successUrl = `${base}/neobrain/payment/success?site=${siteParam}`;
  const failUrl = `${base}/neobrain/payment/fail?site=${siteParam}`;

  const paymentUrl = robokassa.buildPaymentUrl({
    outSum: resolved.amountRub,
    invId,
    description: resolved.description,
    shp,
    recurring: resolved.recurring,
    receiptItems,
    successUrl,
    failUrl,
    resultUrl: config.robokassa.resultUrl,
  });

  res.json({ ok: true, paymentUrl, invId });
}

function extractShp(body) {
  const shp = {};
  for (const [k, v] of Object.entries(body || {})) {
    if (k.startsWith("Shp_")) shp[k.slice(4)] = String(v);
  }
  return shp;
}

async function fulfillPayment(payment) {
  const meta = payment.productMeta || {};
  if (payment.status === "succeeded") return;

  const user = payment.subscription?.user;
  const userLabel = user ? user.displayName || user.email : "клиент";
  let claimed = false;

  // Для баланса и подписки статус и сайд-эффект — в одной транзакции:
  // либо платёж подтверждён и деньги/дни начислены, либо ничего.
  if (payment.productType === "balance_topup") {
    await prisma.$transaction(async (tx) => {
      const c = await tx.payment.updateMany({
        where: { id: payment.id, status: "pending" },
        data: { status: "succeeded", confirmedAt: new Date() },
      });
      if (c.count === 0) return;
      await tx.user.update({
        where: { id: user.id },
        data: { balanceRub: { increment: Number(payment.amountRub) } },
      });
      // Ledger в той же транзакции: пополнение и аудит-запись либо оба
      // применяются, либо оба откатываются (paymentId — идемпотентный ключ).
      await tx.billingEntry.create({
        data: billingLedger.topupData({
          userId: user.id,
          paymentId: payment.id,
          amountRub: Number(payment.amountRub),
          meta: { productType: payment.productType, provider: "robokassa" },
        }),
      });
      claimed = true;
    });
  } else if (payment.productType === "subscription" && meta.plan) {
    await prisma.$transaction(async (tx) => {
      const c = await tx.payment.updateMany({
        where: { id: payment.id, status: "pending" },
        data: { status: "succeeded", confirmedAt: new Date() },
      });
      if (c.count === 0) return;
      await subC.activate(user.id, meta.plan, meta.durationDays, tx);
      claimed = true;
    });
  } else {
    const c = await prisma.payment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: { status: "succeeded", confirmedAt: new Date() },
    });
    claimed = c.count > 0;
  }

  if (!claimed) return;

  // Аудит: успешный платёж.
  audit.record(null, {
    kind: "payment",
    action: "payment_success",
    actorType: "system",
    details: {
      paymentId: payment.id,
      invId: payment.invId,
      productType: payment.productType,
      amountRub: String(payment.amountRub),
      userId: payment.subscription?.userId || null,
    },
  });

  if (payment.productType === "subscription" && meta.plan) {
    // Год — без автопродления; месяц — с авто, кроме тарифов хостинга.
    if (meta.plan !== "free" && meta.period !== "year" && !meta.hosting) {
      await prisma.subscription.update({
        where: { userId: user.id },
        data: { autoRenew: true },
      });
    }
    await sendAdminAlert(
      `💳 Robokassa: ${userLabel} оплатил тариф ${meta.plan} — ${payment.amountRub} ₽ (InvId ${payment.invId})`
    );
  } else if (payment.productType === "education_support") {
    await sendAdminAlert(
      `📚 Добровольный платёж за обучение: ${userLabel} — ${payment.amountRub} ₽ (InvId ${payment.invId}). Спасибо за поддержку NeoBrain Learn!`
    );
  } else if (payment.productType === "balance_topup") {
    await sendAdminAlert(
      `💳 Пополнение: ${userLabel} +${payment.amountRub} ₽ (InvId ${payment.invId})`
    );
  } else if (payment.productType === "asset_source") {
    await sendAdminAlert(
      `🎮 Заказ исходников: ${userLabel}, игра «${meta.gameSlug || "?"}» — ${payment.amountRub} ₽ (InvId ${payment.invId}). Передать файлы и лицензию вручную.`
    );
  }
}

async function robokassaResult(req, res) {
  if (!config.isRobokassaConfigured()) {
    return res.status(503).send("not configured");
  }

  const body = req.body && Object.keys(req.body).length ? req.body : req.query;
  const outSum = body.OutSum;
  const invId = body.InvId;
  const signature = (body.SignatureValue || "").toLowerCase();
  const shp = extractShp(body);

  if (!outSum || !invId || !signature) {
    return res.status(400).send("bad request");
  }

  const expected = robokassa.resultSignature({ outSum, invId, shp }).toLowerCase();
  if (signature !== expected) {
    console.error("[payment] Robokassa: неверная подпись Result URL", { invId });
    return res.status(403).send("bad signature");
  }

  // Ищем сначала в платежах neobrain, потом в игровых (5mb2).
  // Один Robokassa-магазин обслуживает оба сайта — таблицы разные,
  // Result URL общий (см. PROJECT_RULES.md, раздел про Robokassa).
  let payment = await prisma.payment.findFirst({
    where: { invId: Number(invId) },
    include: { subscription: { include: { user: true } } },
  });
  let gamePayment = null;
  if (!payment) {
    gamePayment = await prisma.gamePayment.findFirst({
      where: { invId: Number(invId) },
      include: { gameUser: true },
    });
    if (!gamePayment) {
      console.error("[payment] Robokassa: платёж не найден ни в payments, ни в game_payments", invId);
      return res.status(404).send("not found");
    }
  }

  // Сверка суммы: у игрового платежа поле amountRub тоже Decimal.
  const expectedRub = payment ? Number(payment.amountRub) : Number(gamePayment.amountRub);
  if (Number(outSum) !== expectedRub) {
    console.error("[payment] Robokassa: сумма не совпадает со счётом", {
      invId, outSum, expectedRub,
      source: payment ? "payments" : "game_payments",
    });
    return res.status(400).send("bad sum");
  }

  // Если это игровой платёж — обрабатываем игровым fulfill'ом и выходим.
  if (gamePayment) {
    try {
      await gamePaymentC.fulfillGamePayment(gamePayment);
    } catch (err) {
      console.error("[payment] Robokassa game fulfill error:", err);
      return res.status(500).send("error");
    }
    return res.send(`OK${invId}`);
  }

  try {
    await fulfillPayment(payment);
    recordEvent(req, res, "payment_success", {
      amountRub: Number(payment.amountRub),
      productType: payment.productType,
      userId: payment.subscription && payment.subscription.user ? payment.subscription.user.id : null,
    });
  } catch (err) {
    console.error("[payment] Robokassa fulfill error:", err);
    return res.status(500).send("error");
  }

  res.send(`OK${invId}`);
}

function paymentSuccess(req, res) {
  res.render("neobrain/payment-result", {
    title: "Оплата прошла успешно",
    user: req.user,
    ok: true,
    site: req.query.site === "games" ? "games" : "neobrain",
  });
}

function paymentFail(req, res) {
  res.render("neobrain/payment-result", {
    title: "Оплата не выполнена",
    user: req.user,
    ok: false,
    site: req.query.site === "games" ? "games" : "neobrain",
  });
}

async function paymentStatus(_req, res) {
  res.json({
    configured: config.isRobokassaConfigured(),
    educationAmountsRub: config.payments.educationAmountsRub,
    assetSourcePriceRub: config.payments.assetSourcePriceRub,
    plans: subC.PLAN_PRICE_RUB,
  });
}

module.exports = {
  PRODUCT_LABELS,
  createSchema,
  createCheckout,
  robokassaResult,
  paymentSuccess,
  paymentFail,
  paymentStatus,
  // Экспортируется для тестов: чистая функция, БД не трогает. Именно здесь
  // был TDZ-баг с покупкой тарифа хостинга — нужен регресс-тест.
  resolveProduct,
};
