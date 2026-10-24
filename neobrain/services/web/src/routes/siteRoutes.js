// Страницы уровня сайта: /s/:slug/dashboard|analytics|settings.
// Контекст сайта — из URL. Без миграции, без cookie-магии.
const express = require("express");
const prisma = require("../db");
const { requireAuth } = require("../middleware/auth");
const { resolveSite } = require("../middleware/resolveSite");

const router = express.Router();

router.use(requireAuth);
router.use("/:slug", resolveSite);

router.get("/:slug/dashboard", async (req, res, next) => {
  try {
    const site = res.locals.activeSite;
    const [recentDeploys, errorsCount, tokenAgg] = await Promise.all([
      prisma.deployLog.findMany({
        where: { projectId: site.id },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      prisma.projectError.count({ where: { projectId: site.id } }).catch(() => 0),
      prisma.tokenLog.aggregate({
        where: { projectId: site.id },
        _sum: { costRub: true },
      }).catch(() => ({ _sum: { costRub: 0 } })),
    ]);
    res.render("neobrain/site-dashboard", {
      title: site.name + " — обзор",
      user: req.user,
      site: "neobrain",
      _site: "neobrain",
      _layout: "app",
      activeSite: site,
      sites: res.locals.sites,
      recentDeploys,
      errorsCount,
      tokenSpend: Number(tokenAgg._sum?.costRub || 0),
    });
  } catch (e) { next(e); }
});

router.get("/:slug/analytics", (req, res) => {
  res.render("neobrain/site-analytics", {
    title: res.locals.activeSite.name + " — аналитика",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: res.locals.activeSite,
    sites: res.locals.sites,
  });
});

router.get("/:slug/settings", (req, res) => {
  res.render("neobrain/site-analytics", {
    title: res.locals.activeSite.name + " — настройки",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: res.locals.activeSite,
    sites: res.locals.sites,
  });
});

module.exports = router;
