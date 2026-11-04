// =============================================================================
//  API: прочее — заявки, отзывы, отчёты, подписка, Robokassa, поддержка,
//  FAQ, аналитика витрины (track).
// =============================================================================
const {
  express, leadC, reviewC, reportC, subC, paymentC, supportC, supportChatC, showcaseC,
  requireAuth, validate, rateLimit, ah,
} = require("./_shared");
const { assertPublicUrl } = require("../../utils/ssrf");
const router = express.Router();

// Заявки с лендинга услуг (публично, без входа).
// Проверка цепочки редиректов (публичный инструмент, SSRF-защита).
router.post("/seo/redirects", rateLimit({ windowSec: 60, max: 10 }), ah(async (req, res) => {
  let current = String(req.body && req.body.url || "").trim();
  if (!current) return res.status(400).json({ error: "Укажите URL" });
  if (!/^https?:\/\//i.test(current)) current = "https://" + current;
  const chain = [];
  for (let i = 0; i < 8; i++) {
    let safe;
    try {
      safe = await assertPublicUrl(current);
    } catch (e) {
      return res.status(400).json({ error: e.message, chain });
    }
    let r;
    try {
      r = await fetch(safe, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "User-Agent": "NeoBrain-SEO/1.0" } });
    } catch (e) {
      return res.json({ ok: true, chain, error: "сайт не ответил" });
    }
    const loc = r.headers.get("location");
    chain.push({ url: safe.toString(), status: r.status, location: loc || null });
    try { if (r.body) await r.body.cancel(); } catch (e) { /* ignore */ }
    if (![301, 302, 303, 307, 308].includes(r.status) || !loc) break;
    current = new URL(loc, safe).toString();
  }
  res.json({ ok: true, chain });
}));

router.post("/leads", rateLimit({ windowSec: 3600, max: 5 }), validate(leadC.leadSchema), ah(leadC.create));

// Отзывы (публично: отправка + список одобренных).
router.post("/reviews", rateLimit({ windowSec: 3600, max: 5 }), validate(reviewC.createSchema), ah(reviewC.create));
router.get("/reviews", ah(reviewC.listApproved));

// Личная история расходов + прогресс воронки.
router.get("/reports/me", requireAuth, ah(reportC.myUsage));
router.get("/reports/me/billing", requireAuth, ah(reportC.myBilling));
router.get("/reports/progress", requireAuth, ah(reportC.myProgress));

// Подписка (статус для кабинета).
router.get("/subscription/me", requireAuth, ah(subC.myStatus));

// Robokassa.
router.get("/payments/status", ah(paymentC.paymentStatus));
router.post(
  "/payments/checkout",
  requireAuth,
  rateLimit({ windowSec: 60, max: 15 }),
  validate(paymentC.createSchema),
  ah(paymentC.createCheckout)
);

// ИИ-техподдержка (гостю тоже, жёсткий rate-limit — тратит токены).
router.post("/support/ask", rateLimit({ windowSec: 3600, max: 15 }), validate(supportC.askSchema), ah(supportC.ask));
// AI-чат поддержки: история диалога + потоковый ответ по SSE.
router.get("/support/chat/history", ah(supportChatC.history));
router.post(
  "/support/chat/stream",
  rateLimit({ windowSec: 3600, max: 30 }),
  validate(supportChatC.chatSchema),
  ah(supportChatC.chatStream)
);

// FAQ (публично).
router.get("/faq", ah(supportC.listFaqPublic));

// Аналитика витрины демо-сайтов (Block C.2).
router.get("/track", rateLimit({ windowSec: 60, max: 120 }), ah(showcaseC.track));
router.get("/track/stats", requireAuth, ah(showcaseC.stats));

module.exports = router;
