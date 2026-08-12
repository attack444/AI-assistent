// =============================================================================
//  Админ-зона (только роль admin):
//   - дашборд расходов (Chart.js);
//   - CMS студии: игры, релизы/патчи/новости, статические страницы —
//     всё добавляется без правки кода.
// =============================================================================
const express = require("express");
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
const { requireAuth, requireRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { csrfCheck } = require("../middleware/security");

const onlyAdmin = [requireAuth, requireRole("admin")];

// --- Страницы админки ---
router.get("/neobrain/admin", ...onlyAdmin, (req, res) =>
  res.render("admin/billing", { title: "Дашборд расходов", user: req.user })
);
router.get("/neobrain/admin/cms", ...onlyAdmin, (req, res) =>
  res.render("admin/cms", { title: "CMS студии", user: req.user })
);
router.get("/neobrain/admin/leads", ...onlyAdmin, (req, res) =>
  res.render("admin/leads", { title: "Заявки", user: req.user })
);
router.get("/neobrain/admin/reviews", ...onlyAdmin, (req, res) =>
  res.render("admin/reviews", { title: "Отзывы", user: req.user })
);
router.get("/neobrain/admin/subscriptions", ...onlyAdmin, (req, res) =>
  res.render("admin/subscriptions", { title: "Подписки", user: req.user })
);
router.get("/neobrain/admin/vps", ...onlyAdmin, (req, res) =>
  res.render("admin/vps", { title: "Мониторинг VPS", user: req.user })
);
router.get("/neobrain/admin/support", ...onlyAdmin, (req, res) =>
  res.render("admin/support", { title: "Техподдержка", user: req.user })
);

// --- API дашборда ---
router.get("/api/admin/billing", ...onlyAdmin, adminC.billing);
router.get("/api/admin/resources", ...onlyAdmin, adminC.resources);

// --- API CMS (изменяющее — под CSRF) ---
router.get("/api/admin/games", ...onlyAdmin, cms.listGames);
router.post("/api/admin/games", ...onlyAdmin, csrfCheck, validate(cms.gameSchema), cms.createGame);
router.post("/api/admin/games/:id", ...onlyAdmin, csrfCheck, validate(cms.gamePatchSchema), cms.updateGame);

router.get("/api/admin/releases", ...onlyAdmin, cms.listReleases);
router.post("/api/admin/releases", ...onlyAdmin, csrfCheck, validate(cms.releaseSchema), cms.createRelease);
router.post("/api/admin/releases/:id/publish", ...onlyAdmin, csrfCheck, cms.publishRelease);
router.post("/api/admin/releases/announcement", ...onlyAdmin, csrfCheck, validate(cms.announcementSchema), cms.generateAnnouncement);

router.post("/api/admin/pages", ...onlyAdmin, csrfCheck, validate(cms.pageSchema), cms.upsertPage);

// --- Загрузка файлов (обложки игр, APK/IPA билды) — только админ ---
router.post("/api/admin/upload", ...onlyAdmin, csrfCheck, uploadC.handleUpload);

// --- API заявок (лендинг услуг) ---
router.get("/api/admin/leads", ...onlyAdmin, leadC.list);
router.post("/api/admin/leads/:id/status", ...onlyAdmin, csrfCheck, leadC.updateStatus);

// --- API отзывов (модерация) ---
router.get("/api/admin/reviews", ...onlyAdmin, reviewC.list);
router.post("/api/admin/reviews/:id/status", ...onlyAdmin, csrfCheck, reviewC.updateStatus);

// --- API подписок: выдать/продлить вручную (платёжный шлюз не подключён) ---
router.get("/api/admin/subscriptions", ...onlyAdmin, subC.list);
router.post("/api/admin/subscriptions/grant", ...onlyAdmin, csrfCheck, validate(subC.grantSchema), subC.grant);

// --- API техподдержки: тикеты + FAQ ---
router.get("/api/admin/support/tickets", ...onlyAdmin, supportC.listTickets);
router.get("/api/admin/support/faq", ...onlyAdmin, supportC.listFaq);
router.post("/api/admin/support/faq", ...onlyAdmin, csrfCheck, validate(supportC.faqSchema), supportC.createFaq);
router.delete("/api/admin/support/faq/:id", ...onlyAdmin, csrfCheck, supportC.deleteFaq);

module.exports = router;
