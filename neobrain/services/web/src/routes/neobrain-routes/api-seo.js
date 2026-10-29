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

// Предварительная смета SEO-услуги: реальная стоимость токенов из gateway,
// без «средних цен с потолка». Рынок показываем отдельно как ориентир.
router.post("/seo/quote", rateLimit({ windowSec: 3600, max: 40 }), ah(async (req, res) => {
  const url = String(req.body && req.body.url || "").trim();
  const service = String(req.body && req.body.service || "audit");
  const pages = Math.max(1, Math.min(Number(req.body && req.body.pages) || 1, 500));
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: "Укажите URL сайта" });
  if (!seoServices.bySlug(service)) return res.status(400).json({ error: "Неизвестная услуга" });
  const expectedOutputTokens = Math.min(8000, 700 + pages * 120);
  try {
    const q = await llm.quote({ taskType: "seo", inputText: "SEO " + service + " " + url + " pages=" + pages, expectedOutputTokens });
    const m = await seoMarket.get();
    // Доля услуги от медианного месячного тарифа рынка. Это не «цена с потолка»:
    // база — публичные тарифы конкурентов, доля — объём конкретной работы.
    const SHARE = { audit: 0.8, content: 0.6, optimization: 1.0, monitoring: 1.0 };
    const share = SHARE[service] || 0.08;
    const aiCost = Number(q.costRub || 0);
    let priceRub = aiCost;
    let breakdown = { aiCostRub: aiCost, marketMedianRub: null, share, pagesFactor: 1, marketPartRub: null };
    if (m && m.medianRub) {
      const pagesFactor = Math.min(1.5, 1 + Math.max(0, pages - 10) / 100);
      const marketPart = m.medianRub * share * pagesFactor;
      priceRub = Math.max(aiCost, marketPart);
      breakdown = { aiCostRub: aiCost, marketMedianRub: m.medianRub, share, pagesFactor: Number(pagesFactor.toFixed(2)), marketPartRub: Math.round(marketPart) };
    }
    priceRub = Math.round(priceRub / 10) * 10;
    res.json({
      ok: true,
      quote: { costRub: Number(priceRub), priceRub: Number(priceRub), aiCostRub: aiCost, model: q.model || null, markup: q.markup || null, pages, service },
      breakdown,
      market: m && m.medianRub ? { medianRub: m.medianRub, sample: m.sample, updatedAt: m.updatedAt } : null,
      note: m && m.medianRub
        ? "Смета = доля услуги от медианы публичных тарифов рынка, но не ниже себестоимости токенов. Фиксируется до запуска."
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
router.post("/seo/sites/:id/content", requireAuth, rateLimit({ windowSec: 600, max: 5 }), ah(seoSiteC.generateContent));
router.get("/seo/sites/:id/content", requireAuth, ah(seoSiteC.latestContent));

// Публичная быстрая проверка URL (title/description/h1/og) — без входа.
router.post(
  "/seo/quick-check",
  rateLimit({ windowSec: 3600, max: 30 }),
  validate(seoC.quickCheckSchema),
  ah(seoC.quickCheck)
);

// Пакетный SEO-аудит — в фоне (BullMQ), требует входа и квоты.
router.post("/seo/audit", requireAuth, enforceQuota(), validate(seoC.auditSchema), ah(seoC.enqueueAudit));

// Генерация title+description по тексту — платная (requireBalance).
router.post("/seo/meta", requireAuth, requireBalance(0.01), validate(seoC.metaSchema), ah(seoC.generateMeta));

// Статус фоновой задачи (используется UI для SSE/poll).
router.get("/tasks/:queue/:id", requireAuth, ah(seoC.taskStatus));

// История отчётов аудита + экспорт в PDF (только свои).
router.get("/seo/reports", requireAuth, ah(seoC.listReports));
router.get("/seo/reports/:id/pdf", requireAuth, ah(seoC.reportPdf));

module.exports = router;
