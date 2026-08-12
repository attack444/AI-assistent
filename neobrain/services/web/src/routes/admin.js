// =============================================================================
//  Админский дашборд. Доступ только роли admin.
//  Страницы (EJS, legacy): /neobrain/admin — биллинг Chart.js
//  React UI (web-ui / Next): /admin, /ide — через nginx → web-ui:3000
//  API: /api/admin/{billing,health,users,docker}
// =============================================================================
const express = require("express");
const router = express.Router();
const adminC = require("../controllers/adminController");
const { requireAuth, requireRole } = require("../middleware/auth");

const adminOnly = [requireAuth, requireRole("admin")];

// Legacy EJS-дашборд расходов (оставляем для совместимости).
router.get("/neobrain/admin", ...adminOnly, (req, res) => {
  res.render("admin/billing", { title: "Дашборд расходов", user: req.user });
});

// Подсказка: новый UI живёт на /admin (Next). Удобный редирект с корня админки API-хоста.
router.get("/neobrain/admin/ui", ...adminOnly, (_req, res) => {
  res.redirect(302, "/admin");
});

router.get("/api/admin/billing", ...adminOnly, adminC.billing);
router.get("/api/admin/health", ...adminOnly, adminC.health);
router.get("/api/admin/users", ...adminOnly, adminC.users);
router.get("/api/admin/docker", ...adminOnly, adminC.dockerStatus);

// IDE: статус контейнера / платформы — любому авторизованному клиенту.
router.get("/api/ide/status", requireAuth, adminC.dockerStatus);

module.exports = router;
