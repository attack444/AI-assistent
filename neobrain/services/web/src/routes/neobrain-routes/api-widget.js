// =============================================================================
//  Публичный виджет-консультант на сайтах клиентов.
//  POST /api/widget/chat  { projectId, message, history? }
//  Без CSRF/куки: CORS, rate-limit по IP, только опубликованные проекты.
// =============================================================================
const express = require("express");
const prisma = require("../../db");
const config = require("../../config");
const llm = require("../../llm");
const fs = require("fs/promises");
const path = require("path");
const ah = require("../../utils/asyncHandler");

const router = express.Router();
const hits = new Map();

function cors(req, res, next) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
}

function rateOk(ip) {
  const now = Date.now();
  const row = hits.get(ip) || { at: now, n: 0 };
  if (now - row.at > 60_000) { row.at = now; row.n = 0; }
  row.n++;
  hits.set(ip, row);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (now - v.at > 120_000) hits.delete(k);
  }
  return row.n <= 20;
}

function plainText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000);
}

router.use(cors);

router.post("/chat", ah(async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (!rateOk(ip)) return res.status(429).json({ error: "Слишком много сообщений. Попробуйте через минуту." });

  const projectId = String(req.body && req.body.projectId || "").trim();
  const message = String(req.body && req.body.message || "").trim().slice(0, 2000);
  const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-6) : [];
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(projectId) || !message) {
    return res.status(400).json({ error: "Некорректный запрос" });
  }

  const project = await prisma.project.findFirst({
    where: { id: projectId, published: true },
    select: { id: true, name: true, ownerId: true },
  }).catch(() => null);
  if (!project) return res.status(404).json({ error: "Сайт не найден" });

  const owner = await prisma.user.findUnique({ where: { id: project.ownerId }, select: { balanceRub: true } }).catch(() => null);
  if (!owner || Number(owner.balanceRub || 0) <= 0) {
    return res.json({ answer: "Консультант временно недоступен. Напишите нам через форму на сайте." });
  }

  let context = "";
  try {
    context = plainText(await fs.readFile(path.join(config.sitesRoot, project.id, "index.html"), "utf8"));
  } catch (e) { /* без контекста */ }

  try {
    const r = await llm.complete({
      taskType: "site-widget",
      temperature: 0.4,
      userId: project.ownerId,
      projectId: project.id,
      messages: [
        {
          role: "system",
          content: "Ты — вежливый консультант сайта «" + project.name + "». Отвечай кратко и по-русски, только по информации сайта. Не выдумывай цены, сроки и обещания. Если ответа нет в контексте — предложи оставить заявку или связаться с владельцем. Контекст сайта:\n" + (context || "(контекст недоступен)"),
        },
        ...history.filter((m) => m && (m.role === "user" || m.role === "assistant")).map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 1000) })),
        { role: "user", content: message },
      ],
    });
    res.json({ answer: String(r.text || "Не удалось ответить. Попробуйте позже.").slice(0, 2000) });
  } catch (e) {
    res.status(502).json({ error: "Консультант временно недоступен" });
  }
}));

module.exports = router;
