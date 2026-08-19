// =============================================================================
//  Сборка Express-приложения: middleware + маршруты обоих сайтов.
//
//  Один web-контейнер обслуживает ДВА домена. Как выбираем сайт:
//    - по Host заголовку (neobrain.* → SaaS, 5mb2.* → игры) для «/»;
//    - плюс всегда доступны явные префиксы /neobrain и /games — удобно
//      тестировать локально без двух доменов.
// =============================================================================
const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");

const config = require("./config");
const { loadUser } = require("./middleware/auth");
const { securityHeaders, csrfIssue } = require("./middleware/security");

const neobrain = require("./routes/neobrain");
const gamesRoutes = require("./routes/games");
const adminRoutes = require("./routes/admin");
const seoFiles = require("./controllers/seoFilesController");

const app = express();

// По какому Host отдаём игровую студию, а по какому — SaaS. Вынесено сюда
// (было ниже, у корневого "/"), потому что теперь используется и для
// sitemap.xml/robots.txt — им тоже нужно понимать, какой сайт открыт.
function isGamesHost(req) {
  const host = (req.hostname || "").toLowerCase();
  return config.hostsGames.some((h) => host === h || host.endsWith("." + h));
}

// Шаблонизатор EJS (простой SSR, без тяжёлых фронт-фреймворков).
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Базовые middleware.
app.set("trust proxy", 1); // за nginx — доверяем X-Forwarded-* (правильный req.ip)
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(securityHeaders);
app.use(csrfIssue);
app.use(loadUser); // прикрепляет req.user (SSO)
app.use((req, res, next) => {
  res.locals.legal = config.legal;
  // VK Pixel (Top.Mail.Ru ретаргетинг): id из env. Пусто → пиксель не рендерится
  // (head.ejs проверяет vkPixelId), сайт работает без интеграции как раньше.
  res.locals.vkPixelId = config.vk.pixelId || "";
  next();
});

// SEO: canonical на КАЖДОЙ странице без правки каждого route — собственный же
// SEO-аудит (/neobrain/seo) нашёл, что ни одна страница его не отдавала.
app.use((req, res, next) => {
  res.locals.canonicalUrl = `${req.protocol}://${req.get("host")}${req.originalUrl.split("?")[0]}`;
  res.locals.currentPath = req.path; // для подсветки активного пункта меню
  next();
});

// Подсветка активного пункта меню: точное совпадение ИЛИ вложенный путь
// (напр. /neobrain/learn/js-basics подсвечивает пункт «Обучение» с href
// /neobrain/learn). Доступно во всех EJS-шаблонах как navActive(href).
app.locals.navActive = (currentPath, href) => {
  if (!currentPath) return "";
  if (currentPath === href) return "active";
  if (href !== "/neobrain" && href !== "/games" && currentPath.startsWith(href + "/")) return "active";
  return "";
};

// Доступно во всех EJS-шаблонах: русский лейбл статуса игры вместо сырого
// enum-значения ("released"/"soon"/"dev" по-английски на русскоязычном сайте).
app.locals.gameStatusLabel = (status) =>
  ({ released: "вышла", soon: "скоро", dev: "в разработке" }[status] || status);

// Абсолютный URL для OG/Schema.org (соцсети и краулеры не подтянут относительный путь).
// canonicalUrl строится из заголовка Host — у части сканеров/ботов он отсутствует или
// содержит "абсолютный" request-target, из-за чего голый new URL() кидает Invalid URL и
// рушит рендер всей страницы (500 на ровном месте). try/catch — просто отдаём path как есть.
app.locals.toAbsUrl = (path, base) => {
  if (!path) return path;
  if (/^https?:\/\//.test(path)) return path;
  if (!base) return path;
  try { return new URL(path, base).toString(); } catch (e) { return path; }
};

// Статика: у каждого сайта своя папка. Nginx проксирует всё на этот процесс
// (в проде нет отдельного location для /static/), поэтому кеширование настраиваем
// здесь: браузер день не перезапрашивает файл, а после — сверяется по ETag
// (must-revalidate), так что правки CSS/JS долетают до пользователей без
// версионирования путей.
const staticOpts = { maxAge: "1d", etag: true, setHeaders: (res) => res.set("Cache-Control", "public, max-age=86400, must-revalidate") };
app.use("/static/neobrain", express.static(path.join(__dirname, "public/neobrain"), staticOpts));
app.use("/static/games", express.static(path.join(__dirname, "public/games"), staticOpts));
app.use("/static/admin", express.static(path.join(__dirname, "public/admin"), staticOpts));

// Опубликованные клиентские проекты (см. очередь "deploy" в services/worker).
// В проде (DEPLOY_SANDBOX_MODE=container) — это ПРОКСИ в изолированный
// Docker-контейнер сайта, не прямая раздача файлов процессом web. См.
// deployProxy.js и neobrain/DEPLOY_SANDBOX.md.
app.use("/p", require("./deployProxy"));

// Загруженные админом файлы (обложки игр, APK/IPA билды) — см. uploadController.js.
app.use("/uploads", express.static(process.env.UPLOADS_ROOT || "/data/uploads", staticOpts));

// Проверка живости для healthcheck/nginx.
app.get("/health", (_req, res) => res.json({ ok: true, service: "web" }));

// sitemap.xml/robots.txt: контент зависит от того, с какого домена запрос
// (5mb2 → каталог игр, neobrain → SaaS-страницы) — см. seoFilesController.
app.get("/sitemap.xml", (req, res, next) => {
  req.isGamesHost = isGamesHost(req);
  seoFiles.sitemap(req, res, next);
});
app.get("/robots.txt", (req, res, next) => {
  req.isGamesHost = isGamesHost(req);
  seoFiles.robots(req, res, next);
});

const paymentC = require("./controllers/paymentController");
const ah = require("./utils/asyncHandler");

// Robokassa Result URL — без CSRF (внешний POST от Robokassa).
app.post("/api/payments/robokassa/result", ah(paymentC.robokassaResult));
app.get("/api/payments/robokassa/result", ah(paymentC.robokassaResult));

// --- Общий REST API и админка (одинаковы для обоих доменов) ------------------
app.use("/api", neobrain.api);
app.use("/", adminRoutes);

// --- Явные префиксы (всегда работают, удобно локально) ----------------------
app.use("/neobrain", neobrain.pages);
app.use("/games", gamesRoutes);

// --- Корень «/» отдаём по домену --------------------------------------------
app.get("/", (req, res, next) => {
  if (isGamesHost(req)) return gamesRoutes.handle(req, res, next); // 5mb2 → игры
  return neobrain.pages.handle(req, res, next); // иначе → SaaS
});

// 404 и обработчик ошибок.
// Страница «не найдено» — по сайту: 5mb2.ru (или путь /games) → игровая тема,
// иначе — SaaS-тема. Раньше всегда отдавался neobrain-шаблон даже на 5mb2.ru.
app.use((req, res) => {
  const isGames = req.path === "/games" || req.path.startsWith("/games/") || isGamesHost(req);
  res.status(404).render(isGames ? "games/404" : "partials/404", {
    title: "404",
    user: req.user,
    site: isGames ? "games" : "neobrain",
    description: "Страница не найдена — перейдите на главную"
  });
});
app.use((err, _req, res, _next) => {
  console.error("[web] ошибка:", err);
  res.status(500).json({ error: "внутренняя ошибка сервера" });
});

module.exports = app;
