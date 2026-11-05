// =============================================================================
//  БЕЗОПАСНОСТЬ: заголовки (защита от XSS/clickjacking) и CSRF-токен.
//  Без внешних зависимостей — чтобы было понятно, что происходит.
// =============================================================================
const crypto = require("crypto");
const config = require("../config");

// Базовые защитные заголовки (аналог helmet, но явно и прозрачно).
function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Игры встраиваются в iframe VK (VK Mini Apps) и Яндекс.Игр: для
  // /static/games/* НЕ запрещаем встраивание заголовком X-Frame-Options: DENY
  // (иначе в VK будет «белый экран»), а вместо него в CSP ограничиваем
  // frame-ancestors доверенными доменами платформ.
  const isGame = req.path.startsWith("/static/games/");
  const isPreview = req.path.startsWith("/p/");
  if (!isGame) {
    // Превью проектов — единственная зона, которую можно встраивать в iframe
    // самого neobrain.site. Для остальных страниц clickjacking-защита остаётся
    // жёсткой (DENY).
    res.setHeader("X-Frame-Options", isPreview ? "SAMEORIGIN" : "DENY");
  }
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  // CSP: разрешаем свои скрипты/стили + Chart.js с CDN на дашборде.
  // VK ID SDK (виджет входа) грузится с unpkg.com; сам поток VK ID работает
  // на id.vk.com (authorize в новом окне + POST oauth2/auth из браузера), поэтому
  // id.vk.com нужен в script-src/connect-src/frame-src. НО конфиг и статистику
  // SDK тянет с id.vk.ru (vkid_sdk_get_config, stat_events_vkid_sdk) — проверено
  // на живом рендере; без id.vk.ru в connect-src кнопка не дорисовывается.
  const cspParts = [
    "default-src 'self'",
    "img-src 'self' data: https:",
    // VK Pixel (Top.Mail.Ru): script + connect для code.js и beacon'а.
    //   top-fwz1.mail.ru — основной код и пиксель; privacy-cs.mail.ru — sync-loader.js
    //   (cross-domain синхронизация cookie), его нужно и в script-src, и в connect-src.
    // Яндекс.Метрика: mc.yandex.ru — tag.js (script), хиты (connect) и websocket
    //   wss://mc.yandex.ru/solid.ws (отправка в реальном времени) — в connect-src.
    // VK ID SDK (виджет входа) грузится с unpkg.com — он в script-src.
    "script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://top-fwz1.mail.ru https://privacy-cs.mail.ru https://unpkg.com https://mc.yandex.ru https://static.cloudflareinsights.com https://www.googletagmanager.com 'unsafe-inline' blob:",
    "connect-src 'self' wss://neobrain.site https://top-fwz1.mail.ru https://privacy-cs.mail.ru https://id.vk.com https://id.vk.ru https://mc.yandex.ru wss://mc.yandex.ru https://unpkg.com https://stats.vk-portal.net https://vk.com https://ad.mail.ru https://cloudflareinsights.com https://static.cloudflareinsights.com https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://analytics.google.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net",
    "font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net",
    "worker-src 'self' blob: https://cdn.jsdelivr.net",
  ];
  if (isGame) {
    // VK Mini Apps встраивают игру в свой iframe — разрешаем именно VK
    // (и самого себя для предпросмотра на 5mb2.ru).
    cspParts.push("frame-ancestors 'self' https://vk.com https://*.vk.com https://*.vk.me https://vk.ru https://m.vk.ru https://ok.ru https://*.ok.ru https://m.ok.ru");
  } else {
    cspParts.push("frame-src 'self' https://id.vk.com https://id.vk.ru https://mc.yandex.ru");
  }
  res.setHeader("Content-Security-Policy", cspParts.join("; "));
  next();
}

// --- CSRF: double-submit cookie ---------------------------------------------
// Выдаём токен в куки; форма/JS обязаны прислать его же в заголовке/поле.
function csrfIssue(req, res, next) {
  let token = req.cookies?.csrf;
  if (!token) {
    token = crypto.randomBytes(16).toString("hex");
    res.cookie("csrf", token, { sameSite: "lax", secure: req.secure, path: "/" });
  }
  res.locals.csrf = token; // доступно в шаблонах как <%= csrf %>
  req.csrfToken = token;
  next();
}

// Проверяем CSRF на «изменяющих» методах (POST/PUT/DELETE).
function csrfCheck(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  // Публичные эндпоинты API интеграций (/api/integrations/audit|deploy|fix|status)
  // аутентифицируются НЕ куки-сессией, а заголовком Authorization: Bearer <ключ>.
  // Такой заголовок браузер не подставит автоматически при CSRF-атаке, поэтому
  // CSRF-токен тут не нужен и только мешает внешним интеграциям (curl и т.п.).
  // Управление ключами (/api/integrations/keys*) остаётся под CSRF (куки-сессия).
  const fullPath = (req.baseUrl || "") + req.path;
  if (
    fullPath.startsWith("/api/integrations/audit") ||
    fullPath.startsWith("/api/integrations/deploy") ||
    fullPath.startsWith("/api/integrations/fix") ||
    fullPath.startsWith("/api/integrations/status/") ||
    fullPath.startsWith("/api/track-error/") || // Error Tracking (внешний вызов)
    fullPath === "/api/analytics/track" ||      // Beacon трекера клиентских сайтов (2026-10-25)
    fullPath === "/api/analytics/event"         // Beacon событий платформы
    || fullPath.startsWith("/api/widget/")       // виджет-консультант на сайтах клиентов
    || fullPath === "/api/seo/quote"             // публичная смета SEO-услуг
  ) {
    return next(); 
  }
  const sent = req.headers["x-csrf-token"] || req.body?._csrf;
  if (!sent || sent !== req.cookies?.csrf) {
    return res.status(403).json({ error: "CSRF-токен неверный" });
  }
  // Дополнительный барьер против cookie tossing: браузер присылает Origin,
  // и он должен совпадать с нашим хостом/известным доменом.
  const origin = req.get("origin");
  if (origin) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      const allowed = new Set([
        String(req.hostname || "").toLowerCase(),
        "neobrain.site", "www.neobrain.site",
        "5mb2.ru", "www.5mb2.ru",
        ...(config.hostsGames || []).map((h) => String(h).toLowerCase()),
      ]);
      if (!allowed.has(host)) return res.status(403).json({ error: "CSRF-токен неверный" });
    } catch {
      return res.status(403).json({ error: "CSRF-токен неверный" });
    }
  }
  next();
}

module.exports = { securityHeaders, csrfIssue, csrfCheck };
