// =============================================================================
//  ИИ-ТЕХПОДДЕРЖКА. POST /api/support/ask:
//   1) читает базу support_faq;
//   2) просит модель ответить вежливо от лица техподдержки NeoBrain;
//   3) сохраняет диалог в support_tickets;
//   4) если вопрос похож на критичный (оплата/доступ/потеря данных) —
//      статус "pending_admin" + алерт админу в Telegram.
//  Доступен без входа — гость тоже должен смочь спросить поддержку.
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const llm = require("../llm");
const { sendAdminAlert } = require("../notify");
const { recordEvent } = require("../utils/analytics");

const askSchema = z.object({
  message: z.string().min(3, "опишите вопрос подробнее").max(2000),
});

// Детерминированный список ключевых слов вместо "спроси у модели, критично
// ли это": от эскалации по оплате/доступу зависят реальные деньги и доступ
// клиента, а модель иногда забывает пометить критичность в свободном тексте.
const CRITICAL_KEYWORDS = [
  "оплат", "плат", "деньги", "спис", "возврат", "счет", "счёт", "карта", "карту",
  "не могу войти", "не могу зайти", "заблокир", "взлом", "потерял", "удалил",
  "не запускается", "не открывается", "не работает", "упал", "критичн",
  "payment", "billing", "refund", "hacked",
];

function looksCritical(message) {
  const lower = message.toLowerCase();
  return CRITICAL_KEYWORDS.some((kw) => lower.includes(kw));
}

async function loadFaqContext() {
  const items = await prisma.supportFaq.findMany({ orderBy: { createdAt: "asc" }, take: 50 });
  if (!items.length) return "(база FAQ пока пуста — отвечай на основе общих знаний о платформе)";
  return items.map((f, i) => `${i + 1}. Вопрос: ${f.question}\nОтвет: ${f.answer}`).join("\n\n");
}

const SUPPORT_SYSTEM = `Ты — вежливый сотрудник техподдержки NeoBrain (платформа, где
ИИ-агент работает с файлами проекта, плюс SEO-инструменты и обучение). Отвечай
по-русски, кратко и по делу. Хостинга, деплоя, публикации сайтов, доменов и SSL
в продукте нет — не обещай их. Если вопрос есть в базе FAQ ниже — используй
готовый ответ, адаптируя тон. Если точного ответа не знаешь — честно скажи,
что передашь вопрос администратору, и НЕ выдумывай факты о ценах/функциях,
которых нет в FAQ.`;

async function ask(req, res) {
  const { message } = req.body;
  const faq = await loadFaqContext();
  const messages = [
    { role: "system", content: `${SUPPORT_SYSTEM}\n\nБаза FAQ:\n${faq}` },
    { role: "user", content: message },
  ];

  let aiResponse;
  try {
    const result = await llm.complete({ taskType: "support", messages, userId: req.user?.id });
    aiResponse = result.text;
  } catch (err) {
    aiResponse = "Извините, сейчас не получилось сформировать ответ. Передал ваш вопрос администратору — скоро вам ответят.";
  }

  const critical = looksCritical(message);
  const status = critical ? "pending_admin" : "resolved";

  const ticket = await prisma.supportTicket.create({
    data: { userId: req.user?.id || null, message, aiResponse, status },
  });

  if (critical) {
    const shortId = ticket.id.slice(0, 8);
    await sendAdminAlert(
      `⚠️ Нужна помощь админа в тикете #${shortId}\n\n` +
        `Вопрос: ${message.slice(0, 300)}\n\n` +
        `Ответ ИИ: ${aiResponse.slice(0, 300)}\n\n` +
        `Открыть: https://neobrain.site/neobrain/admin/support`
    );
  }

  res.json({ ok: true, ticketId: ticket.id, response: aiResponse, status });
  recordEvent(req, res, "support_asked", { critical });
}

// --- Админ: список тикетов + FAQ CRUD ---
async function listTickets(_req, res) {
  const tickets = await prisma.supportTicket.findMany({
    include: { user: { select: { email: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ tickets });
}

async function listFaq(_req, res) {
  res.json({ faq: await prisma.supportFaq.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }) });
}

const FAQ_CATEGORIES = ["general", "agent", "deploy", "seo", "billing"];
const faqSchema = z.object({
  question: z.string().min(3).max(500),
  answer: z.string().min(3).max(4000),
  category: z.enum(FAQ_CATEGORIES).optional(),
  published: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});
async function createFaq(req, res) {
  const faq = await prisma.supportFaq.create({ data: req.body });
  res.json({ ok: true, faq });
}
async function deleteFaq(req, res) {
  await prisma.supportFaq.delete({ where: { id: req.params.id } }).catch(() => null);
  res.json({ ok: true });
}

// --- Публично (без входа): FAQ для страницы /neobrain/faq и похожих блоков. ---
const CATEGORY_LABEL = {
  general: "Общие вопросы",
  agent: "ИИ-агент и чат",
  deploy: "Проекты и файлы",
  seo: "SEO",
  billing: "Оплата и тарифы",
};
async function loadFaqGroups() {
  const items = await prisma.supportFaq.findMany({
    where: { published: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const byCategory = {};
  for (const item of items) {
    const cat = FAQ_CATEGORIES.includes(item.category) ? item.category : "general";
    (byCategory[cat] = byCategory[cat] || []).push(item);
  }
  return {
    groups: FAQ_CATEGORIES.filter((c) => byCategory[c]?.length).map((c) => ({
      category: c,
      label: CATEGORY_LABEL[c],
      items: byCategory[c],
    })),
    total: items.length,
  };
}

async function listFaqPublic(_req, res) {
  res.json({ ok: true, ...(await loadFaqGroups()) });
}

// Страница /neobrain/faq — вопросы читаются прямо здесь, без похода в чат
// поддержки (см. запрос: "faq должен быть на страницах, а не только в админке").
async function faqPage(req, res) {
  const { groups } = await loadFaqGroups();
  res.render("neobrain/faq", {
    title: "Частые вопросы про ИИ-агента и проекты — NeoBrain",
    description: "Ответы на частые вопросы про ИИ-агента, проекты и файлы, SEO и тарифы NeoBrain.",
    user: req.user,
    groups,
  });
}

module.exports = {
  ask,
  askSchema,
  listTickets,
  listFaq,
  createFaq,
  deleteFaq,
  faqSchema,
  looksCritical,
  listFaqPublic,
  faqPage,
  FAQ_CATEGORIES,
  CATEGORY_LABEL,
};
