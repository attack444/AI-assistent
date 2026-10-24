// =============================================================================
//  API: SEO (quick-check, audit, meta, reports, PDF, tasks).
// =============================================================================
const {
  express, seoC,
  requireAuth, validate, rateLimit, enforceQuota, requireBalance, ah,
} = require("./_shared");
const router = express.Router();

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
