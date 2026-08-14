// =============================================================================
//  Роуты автономного ИИ-инженера.
//  Страница-конструктор: /neobrain/build
//  API: /api/build ...
// =============================================================================
const express = require("express");
const router = express.Router();
const build = require("../controllers/buildController");
const { requireAuth } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { csrfCheck } = require("../middleware/security");
const { rateLimit, requireBalance } = require("../middleware/quota");

// Страница-конструктор (чат + live-стрим + превью).
router.get("/neobrain/build", requireAuth, (req, res) =>
  res.render("neobrain/builder", { title: "ИИ-конструктор", user: req.user })
);

// API.
router.post(
  "/api/build",
  requireAuth,
  requireBalance(0.001),
  rateLimit({ windowSec: 60, max: 15 }),
  csrfCheck,
  validate(build.startSchema),
  build.start
);
router.get("/api/build/:id", requireAuth, build.status);
router.get("/api/build/:id/events", requireAuth, build.events); // SSE
router.get("/api/build/:id/preview", build.preview); // статика превью
router.get("/api/build/:id/preview/*", build.preview);
router.post("/api/build/:id/publish", requireAuth, csrfCheck, build.publish);

module.exports = router;
