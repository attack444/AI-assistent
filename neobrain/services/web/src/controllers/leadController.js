// =============================================================================
//  ЗАЯВКИ с публичных форм. Ручной SEO-контур с лендингом /neobrain/uslugi
//  удалён 2026-11-06 (см. docs/P3_PROJECT_SEO_2026-11-06.md) — остаются
//  формы игр 5mb2 (newsletter на /games, запросы ассетов /games/assets).
//  Публичная форма (без входа) → сохраняем в БД, менеджер смотрит в админке.
//  Honeypot-поле `website` должно быть пустым — боты его заполняют.
//  При новой заявке админу уходит VK-уведомление (см. sendAdminAlert).
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { recordEvent } = require("../utils/analytics");
const { sendAdminAlert } = require("../notify");
const audit = require("../utils/audit");

const leadSchema = z.object({
  name: z.string().min(1).max(120),
  contact: z.string().min(3).max(200),
  service: z.string().max(60).optional(),
  message: z.string().max(4000).optional(),
  source: z.string().max(60).optional(),
  website: z.string().max(200).optional(), // honeypot
  // 152-ФЗ: активное согласие. HTML-чекбокс приходит как "on" или true.
  consent: z.preprocess(
    (v) => v === true || v === "on" || v === "true" || v === "1",
    z.literal(true, { errorMap: () => ({ message: "Необходимо согласие на обработку персональных данных" }) })
  ),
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

  // 152-ФЗ: фиксируем факт согласия (доказательство для проверки РКН).
  audit.recordAsync(req, {
    kind: "security",
    action: "consent_given",
    actorType: "user",
    actorId: null,
    details: { source: "lead", policy_url: "/neobrain/privacy" },
  });

  // 1) Аналитика — до ответа клиенту.
  try {
    recordEvent(req, res, "lead_created", { service: service || "", source: source || "neobrain" });
  } catch (err) {
    console.error("[lead] recordEvent error:", err && err.message);
  }

  // 2) Отвечаем клиенту.
  res.status(201).json({ ok: true, id: lead.id });

  // 3) Fire-and-forget: уведомляем админа в VK/Telegram.
  setImmediate(() => {
    const serviceLabel = service ? service : "не указана";
    const srcLabel = source || "neobrain";
    const previewMsg = String(message || "").slice(0, 300);
    const adminUrl = "https://neobrain.site/neobrain/admin/leads";
    const lines = [
      "🆕 Новая заявка!",
      "👤 Имя: " + name,
      "📞 Контакт: " + contact,
      "🛠 Услуга: " + serviceLabel,
      "📄 Источник: " + srcLabel,
      previewMsg ? "💬 Текст: " + previewMsg : "",
      "Админка: " + adminUrl,
    ].filter(Boolean);
    sendAdminAlert(lines.join("\n"))
      .catch((err) => console.error("[lead] sendAdminAlert error:", err && err.message));
  });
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
