// =============================================================================
//  AI-чат поддержки NeoBrain.
//
//  Это не «чат с моделью вообще»: ответы строятся по FAQ, справке и канону
//  продукта, история хранится в PostgreSQL, а критичные вопросы уходят
//  оператору. Стриминг — обычный SSE, как у ИИ-агента, без Cloudflare/React.
// =============================================================================
const crypto = require("crypto");
const { z } = require("zod");
const prisma = require("../db");
const llm = require("../llm");
const helpArticles = require("../helpArticles");
const { sendAdminAlert } = require("../notify");
const { recordEvent } = require("../utils/analytics");
const { looksCritical } = require("./supportController");

const GUEST_COOKIE = "support_sid";
const chatSchema = z.object({
  message: z.string().trim().min(2, "опишите вопрос подробнее").max(2000, "слишком длинное сообщение"),
});

const SYSTEM = `Ты — AI-помощник техподдержки NeoBrain. Пиши по-русски, кратко и по делу,
дружелюбно, без канцелярита. Опирайся ТОЛЬКО на базу знаний ниже и канон:
NeoBrain — платформа, где ИИ-агент работает с файлами проекта (код, тексты,
данные, документы), плюс SEO-инструменты и обучение. В продукте НЕТ хостинга,
деплоя, публикации сайтов, доменов, SSL и SSO с 5mb2.ru — не обещай их.
Не выдумывай цены, лимиты и функции. Если ответа нет в базе или вопрос про
оплату/доступ/потерю данных/конкретный аккаунт — честно скажи, что передаёшь
оператору, и добавь в конец ответа маркер [[ESCALATE]].
Никогда не проси пароль, код 2FA или платёжные данные.`;

const GAMES_SYSTEM = `Ты — AI-помощник поддержки 5MB2 GAMES (игровая студия: каталог игр,
релизы, патчи, аккаунт игрока). Пиши по-русски, кратко и по делу, не выдумывай
даты релизов и функции. Никогда не проси пароль или код. Вопросы про NeoBrain
(ИИ-агент, SEO, обучение) направляй на neobrain.site — это отдельный продукт.
Если нужен человек или вопрос про платёж/доступ — скажи, что передаёшь оператору,
и добавь маркер [[ESCALATE]].`;

const WANTS_HUMAN = /(оператор|человек|жив(ая|ой) поддержк|админ|позовите|соедините)/i;

function cleanForPrompt(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function loadKnowledge() {
  const [faq, articles] = await Promise.all([
    prisma.supportFaq.findMany({ where: { published: true }, orderBy: { sortOrder: "asc" }, take: 100 }).catch(() => []),
    Promise.resolve(helpArticles.all ? helpArticles.all() : []),
  ]);
  const faqText = faq.map((f, i) => `${i + 1}. Вопрос: ${f.question}\nОтвет: ${f.answer}`).join("\n\n");
  const helpText = articles.map((a) => `# ${a.title}\n${cleanForPrompt(a.body)}`).join("\n\n");
  return `FAQ:\n${faqText || "(пусто)"}\n\nСправка:\n${helpText || "(пусто)"}`.slice(0, 18000);
}

function guestKey(req, res, { create = false } = {}) {
  let key = req.cookies?.[GUEST_COOKIE];
  if (!key && create) {
    key = crypto.randomUUID();
    res.cookie(GUEST_COOKIE, key, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.secure,
      maxAge: 30 * 24 * 3600 * 1000,
    });
  }
  return key || null;
}

async function findConversation(req, res, { create = false } = {}) {
  const userId = req.user?.id || null;
  const key = userId ? null : guestKey(req, res, { create });
  if (!userId && !key) return null;
  const where = userId ? { userId, status: { not: "closed" } } : { guestKey: key, status: { not: "closed" } };
  let conversation = await prisma.supportConversation.findFirst({
    where,
    orderBy: { updatedAt: "desc" },
  });
  if (!conversation && create) {
    conversation = await prisma.supportConversation.create({
      data: { userId, guestKey: key, status: "ai" },
    });
  }
  return conversation;
}

async function history(req, res) {
  const conversation = await findConversation(req, res, { create: true });
  const messages = conversation
    ? await prisma.supportMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: "asc" },
        take: 60,
      })
    : [];
  res.json({
    ok: true,
    conversation: conversation
      ? { id: conversation.id, status: conversation.status, escalatedAt: conversation.escalatedAt }
      : null,
    messages: messages.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt })),
  });
}

function sse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function chatStream(req, res) {
  const message = String(req.body.message || "").trim();
  const conversation = await findConversation(req, res, { create: true });
  if (!conversation) return res.status(400).json({ error: "не удалось создать диалог" });

  const previous = await prisma.supportMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  await prisma.supportMessage.create({
    data: { conversationId: conversation.id, role: "user", content: message },
  });

  const knowledge = await loadKnowledge();
  const isGames = /(^|\.)5mb2\.ru$/i.test(req.hostname || "") || /(^|\.)5mb2\./i.test(req.hostname || "");
  const system = isGames ? GAMES_SYSTEM : SYSTEM;
  const messages = [
    { role: "system", content: `${system}\n\nБаза знаний:\n${knowledge}` },
    ...previous
      .filter((m) => ["user", "assistant", "operator"].includes(m.role))
      .map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.role === "operator" ? `Оператор: ${m.content}` : m.content })),
    { role: "user", content: message },
  ];

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
  sse(res, "meta", { conversationId: conversation.id, status: conversation.status });

  let fullText = "";
  let done = null;
  let failed = false;
  try {
    for await (const ev of llm.completeStream({
      taskType: "support",
      messages,
      userId: req.user?.id,
      charge: false,
      hold: false,
    })) {
      if (ev.type === "delta" && ev.delta) {
        fullText += ev.delta;
        sse(res, "delta", { text: ev.delta });
      } else if (ev.type === "done") {
        done = ev;
      }
    }
  } catch (err) {
    failed = true;
    console.error("[support-chat] stream:", err.message);
  }

  let escalate = failed || WANTS_HUMAN.test(message) || looksCritical(message) || /\[\[ESCALATE\]\]/i.test(fullText);
  fullText = fullText.replace(/\[\[ESCALATE\]\]/gi, "").trim();
  if (!fullText) {
    fullText = failed
      ? "Извините, сейчас не получилось ответить. Я передал вопрос оператору — он подключится."
      : "Уточните, пожалуйста, вопрос — и я постараюсь помочь.";
    if (failed) escalate = true;
  }

  const assistant = await prisma.supportMessage.create({
    data: { conversationId: conversation.id, role: "assistant", content: fullText },
  });

  const alreadyEscalated = conversation.status === "pending_admin" || !!conversation.escalatedAt;
  if (escalate && !alreadyEscalated) {
    await prisma.$transaction([
      prisma.supportConversation.update({
        where: { id: conversation.id },
        data: { status: "pending_admin", escalatedAt: new Date(), lastMessageAt: new Date() },
      }),
      prisma.supportTicket.create({
        data: {
          userId: req.user?.id || null,
          conversationId: conversation.id,
          message,
          aiResponse: fullText,
          status: "pending_admin",
        },
      }),
    ]);
    const shortId = conversation.id.slice(0, 8);
    await sendAdminAlert(
      `⚠️ AI-поддержка: нужен оператор #${shortId}\n\n` +
        `Вопрос: ${message.slice(0, 300)}\n\n` +
        `Ответ ИИ: ${fullText.slice(0, 300)}\n\n` +
        `Открыть: https://neobrain.site/neobrain/admin/support`
    ).catch(() => {});
  } else {
    await prisma.supportConversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: new Date() },
    });
  }

  recordEvent(req, res, "support_chat", { escalated: escalate, failed });
  sse(res, "done", {
    conversationId: conversation.id,
    messageId: assistant.id,
    status: escalate ? "pending_admin" : "resolved",
    cited: done ? { model: done.model, tokens: Number(done.promptTokens || 0) + Number(done.outputTokens || 0) } : null,
  });
  res.end();
}

module.exports = { chatSchema, history, chatStream, GUEST_COOKIE };
