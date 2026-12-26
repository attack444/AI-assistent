// =============================================================================
//  Админ-зона (только роль admin):
//   - дашборд расходов (Chart.js);
//   - CMS студии: игры, релизы/патчи/новости, статические страницы —
//     всё добавляется без правки кода.
// =============================================================================
const express = require("express");
const config = require("../config");
const prisma = require("../db");
const router = express.Router();

// res.locals.site — доступен во всех инклюдах (напр. foot.ejs).
router.use((req, res, next) => {
  res.locals.site = "neobrain";
  next();
});
const adminC = require("../controllers/adminController");
const cms = require("../controllers/cmsController");
const leadC = require("../controllers/leadController");
const reviewC = require("../controllers/reviewController");
const subC = require("../controllers/subscriptionController");
const uploadC = require("../controllers/uploadController");
const supportC = require("../controllers/supportController");
const adminLlmC = require("../controllers/adminLlmSettingsController");
const analyticsC = require("../controllers/analyticsController");
const agentEffC = require("../controllers/agentEffectivenessController");
const { requireAuth, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { csrfCheck } = require("../middleware/security");
const ah = require("../utils/asyncHandler");

const onlyAdmin = [requireAuth, requireRole("admin")];

// --- Страницы админки ---
router.get("/neobrain/admin", ...onlyAdmin, (req, res) =>
  res.render("admin/billing", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Дашборд расходов", user: req.user })
);
router.get("/neobrain/admin/cms", ...onlyAdmin, (req, res) =>
  res.render("admin/cms", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "CMS студии", user: req.user })
);
router.get("/neobrain/admin/leads", ...onlyAdmin, (req, res) =>
  res.render("admin/leads", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Заявки", user: req.user })
);
router.get("/neobrain/admin/reviews", ...onlyAdmin, (req, res) =>
  res.render("admin/reviews", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Отзывы", user: req.user })
);
router.get("/neobrain/admin/subscriptions", ...onlyAdmin, (req, res) =>
  res.render("admin/subscriptions", { _layout: "app", activeSite: null, sites: [], currentPath: req.path,
    title: "Подписки",
    user: req.user,
    robokassaConfigured: config.isRobokassaConfigured(),
    robokassaTestMode: config.robokassa?.testMode || false,
  })
);
router.get("/neobrain/admin/vps", ...onlyAdmin, (req, res) =>
  res.render("admin/vps", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Мониторинг VPS", user: req.user })
);
router.get("/neobrain/admin/support", ...onlyAdmin, (req, res) =>
  res.render("admin/support", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Техподдержка", user: req.user })
);
router.get("/neobrain/admin/llm-settings", ...onlyAdmin, (req, res) =>
  res.render("admin/llm-settings", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Настройки ИИ-чата", user: req.user })
);
router.get("/neobrain/admin/analytics", ...onlyAdmin, (req, res) =>
  res.render("admin/analytics", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Аналитика", user: req.user })
);
router.get("/neobrain/admin/agent", ...onlyAdmin, (req, res) =>
  res.render("admin/agent-effectiveness", { _layout: "app", activeSite: null, sites: [], currentPath: req.path, title: "Эффективность агента", user: req.user })
);

// --- API дашборда ---
// ah() — необработанный reject в async-хендлере валит ВЕСЬ web-процесс
// (см. index.js), а не только этот один запрос — оборачиваем весь API.
router.get("/api/admin/billing", ...onlyAdmin, ah(adminC.billing));
router.get("/api/admin/analytics", ...onlyAdmin, ah(analyticsC.stats));
router.get("/api/admin/agent-effectiveness", ...onlyAdmin, ah(agentEffC.stats));
router.get("/api/admin/resources", ...onlyAdmin, ah(adminC.resources));
router.get("/api/admin/queues", ...onlyAdmin, ah(adminC.queuesStatus));
router.get("/api/admin/uptime-check", ...onlyAdmin, ah(async (req, res) => {
  const { checkSites } = require("../uptimeWatchdog");
  const results = await checkSites();
  res.json({ ok: true, results });
}));
router.get("/api/admin/ai-fallback", ...onlyAdmin, ah(async (req, res) => {
  const { testFallback } = require("../aiEval");
  res.json(await testFallback());
}));
router.get("/api/admin/ai-eval", ...onlyAdmin, ah(async (req, res) => {
  const { runEval } = require("../aiEval");
  res.json(await runEval({ limit: req.query.limit || 3 }));
}));
router.get("/api/admin/digest", ...onlyAdmin, ah(async (req, res) => {
  const { runDigest } = require("../dailyDigest");
  res.json(await runDigest({ send: req.query.send === "1" }));
}));

// --- API CMS (изменяющее — под CSRF) ---
router.get("/api/admin/games", ...onlyAdmin, ah(cms.listGames));
router.post("/api/admin/games", ...onlyAdmin, csrfCheck, validate(cms.gameSchema), ah(cms.createGame));
router.post("/api/admin/games/:id", ...onlyAdmin, csrfCheck, validate(cms.gamePatchSchema), ah(cms.updateGame));
router.delete("/api/admin/games/:id", ...onlyAdmin, csrfCheck, ah(cms.deleteGame));

router.get("/api/admin/releases", ...onlyAdmin, ah(cms.listReleases));
router.post("/api/admin/releases", ...onlyAdmin, csrfCheck, validate(cms.releaseSchema), ah(cms.createRelease));
// ВАЖНО: /announcement и /:id/publish должны идти ДО общего "/:id" —
// Express матчит роуты в порядке регистрации, и POST /releases/:id, стоявший
// раньше, перехватывал POST /releases/announcement как id="announcement"
// (updateRelease не находил такую запись → 404). Реальный баг, а не гипотеза
// — поймали интеграционным тестом tests/api.test.js.
router.post("/api/admin/releases/announcement", ...onlyAdmin, csrfCheck, validate(cms.announcementSchema), ah(cms.generateAnnouncement));
router.post("/api/admin/releases/:id/publish", ...onlyAdmin, csrfCheck, ah(cms.publishRelease));
router.post("/api/admin/releases/:id", ...onlyAdmin, csrfCheck, validate(cms.releaseUpdateSchema), ah(cms.updateRelease));
router.delete("/api/admin/releases/:id", ...onlyAdmin, csrfCheck, ah(cms.deleteRelease));

router.post("/api/admin/pages", ...onlyAdmin, csrfCheck, validate(cms.pageSchema), ah(cms.upsertPage));

// --- Загрузка файлов (обложки игр, APK/IPA билды) — только админ ---
router.post("/api/admin/upload", ...onlyAdmin, csrfCheck, ah(uploadC.handleUpload));

// --- API заявок (лендинг услуг) ---
router.get("/api/admin/leads", ...onlyAdmin, ah(leadC.list));
router.post("/api/admin/leads/:id/status", ...onlyAdmin, csrfCheck, ah(leadC.updateStatus));

// --- API отзывов (модерация) ---
router.get("/api/admin/reviews", ...onlyAdmin, ah(reviewC.list));
router.post("/api/admin/reviews/:id/status", ...onlyAdmin, csrfCheck, ah(reviewC.updateStatus));

// --- API подписок: выдать/продлить вручную (платёжный шлюз не подключён) ---
router.get("/api/admin/subscriptions", ...onlyAdmin, ah(subC.list));

// Последние платежи (для блока в админке подписок).
router.get("/api/admin/payments", ...onlyAdmin, ah(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  const payments = await prisma.payment.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      subscription: {
        include: { user: { select: { email: true, displayName: true } } },
      },
    },
  });
  res.json({
    ok: true,
    payments: payments.map((p) => ({
      id: p.id,
      invId: p.invId,
      productType: p.productType,
      productMeta: p.productMeta,
      amountRub: String(p.amountRub),
      status: p.status,
      provider: p.provider,
      createdAt: p.createdAt,
      confirmedAt: p.confirmedAt,
      userEmail: p.subscription?.user?.email || null,
      userDisplayName: p.subscription?.user?.displayName || null,
    })),
  });
}));
router.post("/api/admin/subscriptions/grant", ...onlyAdmin, csrfCheck, validate(subC.grantSchema), ah(subC.grant));

// --- API техподдержки: тикеты + FAQ ---
router.get("/api/admin/support/tickets", ...onlyAdmin, ah(supportC.listTickets));
router.get("/api/admin/support/faq", ...onlyAdmin, ah(supportC.listFaq));
router.post("/api/admin/support/faq", ...onlyAdmin, csrfCheck, validate(supportC.faqSchema), ah(supportC.createFaq));
router.delete("/api/admin/support/faq/:id", ...onlyAdmin, csrfCheck, ah(supportC.deleteFaq));

// --- API внутренних настроек ИИ-чата ---
router.get("/api/admin/llm-settings", ...onlyAdmin, ah(adminLlmC.get));
router.put("/api/admin/llm-settings", ...onlyAdmin, csrfCheck, ah(adminLlmC.update));
router.post("/api/admin/llm-settings/reset", ...onlyAdmin, csrfCheck, ah(adminLlmC.reset));

module.exports = router;
