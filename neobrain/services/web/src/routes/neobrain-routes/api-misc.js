// =============================================================================
//  API: прочее — заявки, отзывы, отчёты, подписка, Robokassa, поддержка,
//  FAQ, аналитика витрины (track).
// =============================================================================
const {
  express, leadC, reviewC, reportC, subC, paymentC, supportC, showcaseC,
  requireAuth, validate, rateLimit, ah,
} = require("./_shared");
const router = express.Router();

// Заявки с лендинга услуг (публично, без входа).
router.post("/leads", rateLimit({ windowSec: 3600, max: 5 }), validate(leadC.leadSchema), ah(leadC.create));

// Отзывы (публично: отправка + список одобренных).
router.post("/reviews", rateLimit({ windowSec: 3600, max: 5 }), validate(reviewC.createSchema), ah(reviewC.create));
router.get("/reviews", ah(reviewC.listApproved));

// Личная история расходов + прогресс воронки.
router.get("/reports/me", requireAuth, ah(reportC.myUsage));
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

// FAQ (публично).
router.get("/faq", ah(supportC.listFaqPublic));

// Аналитика витрины демо-сайтов (Block C.2).
router.get("/track", rateLimit({ windowSec: 60, max: 120 }), ah(showcaseC.track));
router.get("/track/stats", requireAuth, ah(showcaseC.stats));

module.exports = router;
