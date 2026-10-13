// =============================================================================
//  ЗАЯВКИ с публичного лендинга услуг (/neobrain/uslugi).
//  Публичная форма (без входа) → сохраняем в БД, менеджер смотрит в админке.
//  Honeypot-поле `website` должно быть пустым — боты его заполняют.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");

const leadSchema = z.object({
  name: z.string().min(1).max(120),
  contact: z.string().min(3).max(200),
  service: z.string().max(60).optional(),
  message: z.string().max(4000).optional(),
  source: z.string().max(60).optional(),
  website: z.string().max(200).optional(), // honeypot
});

async function create(req, res) {
  const { name, contact, service, message, source, website } = req.body;
  if (website) {
    // Бот заполнил скрытое поле — тихо "успех", ничего не сохраняем.
    return res.status(201).json({ ok: true });
  }
  const lead = await prisma.lead.create({
    data: {
      name,
      contact,
      service: service || "",
      message: message || "",
      source: source || "neobrain",
    },
  });
  res.status(201).json({ ok: true, id: lead.id });
  recordEvent(req, res, "lead_created", { service: service || "", source: source || "neobrain" });
}

async function list(req, res) {
  const leads = await prisma.lead.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ leads });
}

const statusSchema = z.object({ status: z.enum(["new", "contacted", "closed"]) });

async function updateStatus(req, res) {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "неверный статус" });
  const lead = await prisma.lead
    .update({ where: { id: req.params.id }, data: { status: parsed.data.status } })
    .catch(() => null);
  if (!lead) return res.status(404).json({ error: "заявка не найдена" });
  res.json({ ok: true, lead });
}

module.exports = { create, list, updateStatus, leadSchema };
