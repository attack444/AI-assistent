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

    // Параллельно: БД + Redis (visits для static, metrics для dynamic).
    const [recentDeploys, errorsCount, tokenAgg, deployTotal] = await Promise.all([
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
      prisma.deployLog.count({ where: { projectId: site.id } }).catch(() => 0),
    ]);

    // Redis: визиты (static) и метрики (dynamic). Ошибка Redis не должна валить страницу.
    let visits = { today: 0, week: 0, updated: null };
    let metrics = null;
    try {
      const redis = require("../redis");
      if (site.type === "static") {
        const v = await redis.hgetall("visits:" + site.id);
        if (v && v.updated) {
          visits = { today: Number(v.today) || 0, week: Number(v.week) || 0, updated: v.updated };
        }
      } else if (site.type === "dynamic") {
        const m = await redis.hgetall("metrics:app-" + site.id);
        if (m && m.ts) {
          metrics = {
            cpu: Number(m.cpu) || 0,
            memUsed: Number(m.memUsed) || 0,
            memLimit: Number(m.memLimit) || 0,
            memPct: Number(m.memPct) || 0,
            ts: m.ts,
          };
        }
      }
    } catch (e) { /* Redis недоступен — покажем нули */ }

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
      deployTotal,
      tokenSpend: Number(tokenAgg._sum?.costRub || 0),
      visits,
      metrics,
    });
  } catch (e) { next(e); }
});

router.get("/:slug/analytics", async (req, res, next) => {
  try {
    const site = res.locals.activeSite;
    const analytics = await require("../controllers/projectAnalyticsController").getStats(site.id, req.query.days);
    res.render("neobrain/site-analytics", {
      title: site.name + " — аналитика",
      user: req.user,
      site: "neobrain",
      _site: "neobrain",
      _layout: "app",
      activeSite: site,
      sites: res.locals.sites,
      currentPath: "/s/" + site.slug + "/analytics",
      analytics,
    });
  } catch (e) { next(e); }
});

router.get("/:slug/settings", (req, res) => {
  // Было: рендерился шаблон site-analytics БЕЗ переменной `analytics` →
  // EJS падал на `analytics.days` (ReferenceError) → 500 на каждое открытие.
  // Теперь — отдельный шаблон настроек (только чтение, см. комментарий в нём).
  res.render("neobrain/site-settings", {
    title: res.locals.activeSite.name + " — настройки",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: res.locals.activeSite,
    sites: res.locals.sites,
    currentPath: "/s/" + res.locals.activeSite.slug + "/settings",
  });
});

module.exports = router;
