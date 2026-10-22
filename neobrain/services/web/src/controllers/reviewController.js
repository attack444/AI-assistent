// =============================================================================
//  ОТЗЫВЫ клиентов. Публичная форма (без входа) → status=pending, попадает в
//  очередь модерации. На сайте показываем только status=approved — так на
//  витрину не попадёт спам/фейк без ведома владельца.
//  Honeypot-поле `website` — как в leadController.js.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");
const { sendAdminAlert } = require("../notify");
const audit = require("../utils/audit");

const createSchema = z.object({
  name: z.string().min(1).max(120),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  text: z.string().min(5).max(2000),
  source: z.enum(["uslugi", "games"]).optional(),
  website: z.string().max(200).optional(), // honeypot
  // 152-ФЗ: активное согласие. HTML-чекбокс приходит как "on" или true.
  consent: z.preprocess(
    (v) => v === true || v === "on" || v === "true" || v === "1",
    z.literal(true, { errorMap: () => ({ message: "Необходимо согласие на обработку персональных данных" }) })
  ),
});

async function create(req, res) {
  const { name, rating, text, source, website } = req.body;
  if (website) {
    // Бот заполнил скрытое поле — тихо "успех", ничего не сохраняем.
    return res.status(201).json({ ok: true });
  }
  const review = await prisma.review.create({
    data: {
      name,
      rating: rating || 5,
      text,
      source: source || "uslugi",
    },
  });

  // 152-ФЗ: фиксируем факт согласия (доказательство для проверки РКН).
  audit.recordAsync(req, {
    kind: "security",
    action: "consent_given",
    actorType: "user",
    actorId: null,
    details: { source: "review", policy_url: "/neobrain/privacy" },
  });

  // 1) Аналитика — пока res ещё живой, ДО отправки ответа.
  try {
    recordEvent(req, res, "review_submitted", { source: source || "uslugi", rating: rating || 5 });
  } catch (err) {
    console.error("[review] recordEvent error:", err && err.message);
  }

  // 2) Отвечаем клиенту.
  res.status(201).json({
    ok: true,
    id: review.id,
    message: "Спасибо! Отзыв появится на сайте после проверки модератором.",
  });

  // 3) Fire-and-forget: уведомляем админа в VK/Telegram ПОСЛЕ ответа.
  setImmediate(() => {
    const stars = "\u2605".repeat(review.rating || 5) + "\u2606".repeat(5 - (review.rating || 5));
    const srcLabel = (source === "games") ? "\u0438\u0433\u0440\u044b" : "\u0443\u0441\u043b\u0443\u0433\u0438";
    const previewText = String(text || "").slice(0, 200);
    const adminUrl = "https://neobrain.site/neobrain/admin/reviews";
    const lines = [
      "\u{1F195} \u041d\u043e\u0432\u044b\u0439 \u043e\u0442\u0437\u044b\u0432 (" + srcLabel + ")",
      stars + " " + (review.rating || 5) + "/5",
      "\u041e\u0442: " + name,
      "\u0422\u0435\u043a\u0441\u0442: " + previewText,
      "\u041c\u043e\u0434\u0435\u0440\u0438\u0440\u043e\u0432\u0430\u0442\u044c: " + adminUrl,
    ];
    sendAdminAlert(lines.join("\n"))
      .catch((err) => console.error("[review] sendAdminAlert error:", err && err.message));
  });
}

// Публичный список — только одобренные, для конкретного продукта.
async function listApproved(req, res) {
  const source = ["uslugi", "games"].includes(req.query.source) ? req.query.source : "uslugi";
  const reviews = await prisma.review.findMany({
    where: { source, status: "approved" },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, name: true, rating: true, text: true, createdAt: true },
  });
  res.json({ reviews });
}

// --- Админ: модерация ---
async function list(req, res) {
  const reviews = await prisma.review.findMany({
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  res.json({ reviews });
}

const statusSchema = z.object({ status: z.enum(["pending", "approved", "rejected"]) });

async function updateStatus(req, res) {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "неверный статус" });
  const review = await prisma.review
    .update({ where: { id: req.params.id }, data: { status: parsed.data.status } })
    .catch(() => null);
  if (!review) return res.status(404).json({ error: "отзыв не найден" });
  res.json({ ok: true, review });
}

module.exports = { create, listApproved, list, updateStatus, createSchema };
