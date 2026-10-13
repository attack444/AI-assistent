// =============================================================================
//  Трекинг просмотров страниц. page_view пишется автоматически для GET/HEAD
//  HTML-навигаций (Accept: text/html), минуя API/статику/health. Это «тёплый»
//  слой своей аналитики: события пишутся в фоне (см. utils/analytics.js).
// =============================================================================
const { recordEvent } = require("../utils/analytics");

const SKIP = [
  "/api/",
  "/static/",
  "/uploads/",
  "/health",
  "/favicon",
  "/sitemap",
  "/robots",
  "/p/",
  "/.well-known",
];

function trackPageView(req, res, next) {
  try {
    if (req.method === "GET" || req.method === "HEAD") {
      const p = req.path || "";
      const accept = req.get("accept") || "";
      const skip = SKIP.some((x) => p === x || p.startsWith(x));
      if (!skip && accept.includes("text/html")) {
        recordEvent(req, res, "page_view", {});
      }
    }
  } catch (_) {
    // аналитика не должна ломать запрос
  }
  next();
}

module.exports = { trackPageView };
