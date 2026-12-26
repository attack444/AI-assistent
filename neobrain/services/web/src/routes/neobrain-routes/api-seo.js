// =============================================================================
//  API: SEO (quick-check, audit, meta, reports, PDF, tasks).
// =============================================================================
const {
  express, seoC,
  requireAuth, validate, rateLimit, enforceQuota, requireBalance, ah,
} = require("./_shared");
const router = express.Router();
const llm = require("../../llm");
const seoServices = require("../../seoServices");
const seoMarket = require("../../seoMarket");
const seoSiteC = require("../../controllers/seoSiteController");
const seoIntegrC = require("../../controllers/seoIntegrationsController");
const seoPricing = require("../../seoPricing");
const seoOrderC = require("../../controllers/seoOrderController");

// Предварительная смета SEO-услуги: реальная стоимость токенов из gateway,
// без «средних цен с потолка». Рынок показываем отдельно как ориентир.
router.post("/seo/quote", rateLimit({ windowSec: 3600, max: 40 }), ah(async (req, res) => {
  const url = String(req.body && req.body.url || "").trim();
  const service = String(req.body && req.body.service || "audit");
  const pages = Math.max(1, Math.min(Number(req.body && req.body.pages) || 1, 500));
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: "Укажите URL сайта" });
  if (!seoServices.bySlug(service)) return res.status(400).json({ error: "Неизвестная услуга" });
  try {
    const q = await seoPricing.quote(service, pages, url);
    res.json({
      ok: true,
      quote: {
        costRub: q.priceRub, priceRub: q.priceRub, aiCostRub: q.aiCostRub,
        model: q.model, markup: q.markup, pages: q.pages, service: q.service,
      },
      breakdown: q.breakdown,
      market: q.market,
      note: q.market
        ? "Смета = доля услуги от медианы публичных тарифов автоматизированных платформ, но не ниже себестоимости токенов. Фиксируется до запуска."
        : "Рынок ещё не собран: показана себестоимость токенов. Финальная цена — после аудита.",
    });
  } catch (e) {
    res.status(502).json({ error: "Не удалось рассчитать смету: " + e.message.slice(0, 120) });
  }
}));

// OAuth GSC/GA4 + Яндекс.Вебмастер.
router.get("/seo/sites/:id/integrations", requireAuth, ah(seoIntegrC.status));
router.get("/seo/integrations/:provider/start", requireAuth, ah(seoIntegrC.start));
router.get("/integrations/:provider/callback", ah(seoIntegrC.callback));
router.post("/seo/sites/:id/sync/:provider", requireAuth, rateLimit({ windowSec: 600, max: 6 }), ah(seoIntegrC.sync));

// SEO-сайты клиента: добавление, верификация, baseline-аудит.
router.get("/seo/sites", requireAuth, ah(seoSiteC.listSites));
router.post("/seo/sites", requireAuth, rateLimit({ windowSec: 3600, max: 20 }), ah(seoSiteC.addSite));
router.get("/seo/sites/:id", requireAuth, ah(seoSiteC.getSite));
router.post("/seo/sites/:id/verify", requireAuth, rateLimit({ windowSec: 600, max: 10 }), ah(seoSiteC.verifySite));
router.post("/seo/sites/:id/audit", requireAuth, rateLimit({ windowSec: 600, max: 5 }), ah(seoSiteC.auditSite));
router.delete("/seo/sites/:id", requireAuth, ah(seoSiteC.deleteSite));
router.post("/seo/sites/:id/content", requireAuth, requireBalance(0.01), rateLimit({ windowSec: 600, max: 5 }), ah(seoSiteC.generateContent));
router.get("/seo/sites/:id/content", requireAuth, ah(seoSiteC.latestContent));
router.post("/seo/orders", requireAuth, rateLimit({ windowSec: 600, max: 10 }), ah(seoOrderC.create));
router.get("/seo/orders", requireAuth, ah(seoOrderC.list));
router.get("/seo/orders/:id", requireAuth, ah(seoOrderC.get));

// Публичная быстрая проверка URL (title/description/h1/og) — без входа.
router.post(
  "/seo/quick-check",
  rateLimit({ windowSec: 3600, max: 30 }),
  validate(seoC.quickCheckSchema),
  ah(seoC.quickCheck)
);

// Пакетный SEO-аудит — в фоне (BullMQ), требует входа и квоты.
router.post("/seo/audit", requireAuth, enforceQuota(), validate(seoC.auditSchema), ah(seoC.enqueueAudit));
// Синхронный аудит одного URL — возвращает issues/hints сразу и служит
// контекстом для создания AgentTask «Исправить в IDE».
router.post("/seo/audit-one", requireAuth, rateLimit({ windowSec: 3600, max: 40 }), validate(seoC.auditOneSchema), ah(seoC.auditOne));

// Генерация title+description по тексту — платная (requireBalance).
router.post("/seo/meta", requireAuth, requireBalance(0.01), validate(seoC.metaSchema), ah(seoC.generateMeta));

// Статус фоновой задачи (используется UI для SSE/poll).
router.get("/tasks/:queue/:id", requireAuth, ah(seoC.taskStatus));

// История отчётов аудита + экспорт в PDF (только свои).
router.get("/seo/reports", requireAuth, ah(seoC.listReports));
router.get("/seo/reports/:id/pdf", requireAuth, ah(seoC.reportPdf));

module.exports = router;
