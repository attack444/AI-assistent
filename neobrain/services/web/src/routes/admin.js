// =============================================================================
//  Админский дашборд. Доступ только роли admin.
//  SPA:       /admin, /ide  (React + Tailwind)
//  Legacy:    /neobrain/admin (график Chart.js)
//  API:       /api/admin/*
// =============================================================================
const path = require("path");
const express = require("express");
const router = express.Router();
const adminC = require("../controllers/adminController");
const { requireAuth, requireRole } = require("../middleware/auth");

const SPA_INDEX = path.join(__dirname, "../public/app/index.html");

function serveSpa(_req, res) {
  res.sendFile(SPA_INDEX);
}

// React SPA — главная хостинг-админка и IDE neobrain.
router.get("/admin", requireAuth, requireRole("admin"), serveSpa);
router.get("/ide", requireAuth, serveSpa);

// Legacy дашборд расходов (Chart.js).
router.get("/neobrain/admin", requireAuth, requireRole("admin"), (req, res) => {
  res.render("admin/billing", { title: "Дашборд расходов", user: req.user });
});

// API
router.get("/api/admin/billing", requireAuth, requireRole("admin"), adminC.billing);
router.get("/api/admin/system-health", requireAuth, requireRole("admin"), adminC.systemHealth);
router.get("/api/admin/users", requireAuth, requireRole("admin"), adminC.recentUsers);

module.exports = router;
