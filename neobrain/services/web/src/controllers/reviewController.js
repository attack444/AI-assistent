// =============================================================================
//  ОТЗЫВЫ клиентов. Публичная форма (без входа) → status=pending, попадает в
//  очередь модерации. На сайте показываем только status=approved — так на
//  витрину не попадёт спам/фейк без ведома владельца.
//  Honeypot-поле `website` — как в leadController.js.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");

const createSchema = z.object({
  name: z.string().min(1).max(120),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  text: z.string().min(5).max(2000),
  source: z.enum(["uslugi", "games"]).optional(),
  website: z.string().max(200).optional(), // honeypot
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
  res.status(201).json({
    ok: true,
    id: review.id,
    message: "Спасибо! Отзыв появится на сайте после проверки модератором.",
  });
  recordEvent(req, res, "review_submitted", { source: source || "uslugi", rating: rating || 5 });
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
