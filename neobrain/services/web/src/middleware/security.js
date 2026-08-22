// =============================================================================
//  БЕЗОПАСНОСТЬ: заголовки (защита от XSS/clickjacking) и CSRF-токен.
//  Без внешних зависимостей — чтобы было понятно, что происходит.
// =============================================================================
const crypto = require("crypto");

// Базовые защитные заголовки (аналог helmet, но явно и прозрачно).
function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Игры встраиваются в iframe VK (VK Mini Apps) и Яндекс.Игр: для
  // /static/games/* НЕ запрещаем встраивание заголовком X-Frame-Options: DENY
  // (иначе в VK будет «белый экран»), а вместо него в CSP ограничиваем
  // frame-ancestors доверенными доменами платформ.
  const isGame = req.path.startsWith("/static/games/");
  if (!isGame) {
    res.setHeader("X-Frame-Options", "DENY"); // нельзя встроить в iframe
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
    "script-src 'self' https://cdn.jsdelivr.net https://top-fwz1.mail.ru https://unpkg.com 'unsafe-inline'",
    "connect-src 'self' https://top-fwz1.mail.ru https://id.vk.com https://id.vk.ru",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
  ];
  if (isGame) {
    // VK Mini Apps встраивают игру в свой iframe — разрешаем именно VK
    // (и самого себя для предпросмотра на 5mb2.ru).
    cspParts.push("frame-ancestors 'self' https://vk.com https://*.vk.com https://*.vk.me");
  } else {
    cspParts.push("frame-src https://id.vk.com https://id.vk.ru");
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
    res.cookie("csrf", token, { sameSite: "lax", path: "/" });
  }
  res.locals.csrf = token; // доступно в шаблонах как <%= csrf %>
  req.csrfToken = token;
  next();
}

// Проверяем CSRF на «изменяющих» методах (POST/PUT/DELETE).
function csrfCheck(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const sent = req.headers["x-csrf-token"] || req.body?._csrf;
  if (!sent || sent !== req.cookies?.csrf) {
    return res.status(403).json({ error: "CSRF-токен неверный" });
  }
  next();
}

module.exports = { securityHeaders, csrfIssue, csrfCheck };
