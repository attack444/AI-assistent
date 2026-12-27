// =============================================================================
//  Сборка Express-приложения: middleware + маршруты обоих сайтов.
//
//  Один web-контейнер обслуживает ДВА домена. Как выбираем сайт:
//    - по Host заголовку (neobrain.* → SaaS, 5mb2.* → игры) для «/»;
//    - плюс всегда доступны явные префиксы /neobrain и /games — удобно
//      тестировать локально без двух доменов.
// =============================================================================
const path = require("path");

// --- Healthcheck инструментов верификации (fail-fast) ---
// В проде ESLint + html-validate + tsc ОБЯЗАТЕЛЬНЫ. Если их нет — падаем.
// В тестах (NODE_ENV=test, jest ставит сам) эти dev-зависимости не нужны:
// CI/local без полного npm install → process.exit(1) валил jest на импорте.
if (process.env.NODE_ENV !== "test") {
  (async () => {
    const tools = [
      { name: "eslint", mod: "eslint" },
      { name: "html-validate", mod: "html-validate" },
      { name: "tsc", mod: "typescript" },
    ];
    const missing = [];
    for (const t of tools) {
      try {
        require.resolve(t.mod);
      } catch {
        missing.push(t.name);
      }
    }
    if (missing.length) {
      console.error(`[verify-tools] ❌ ОТСУТСТВУЮТ: ${missing.join(", ")}. Проверка кода не будет работать.`);
      process.exit(1);
    }
    console.log("[verify-tools] ✅ ESLint + html-validate + tsc доступны.");
  })();
}

const express = require("express");
const cookieParser = require("cookie-parser");

const config = require("./config");
const { loadUser } = require("./middleware/auth");
const { rateLimit } = require("./middleware/quota");
const { trackPageView } = require("./middleware/analytics");
const { securityHeaders, csrfIssue } = require("./middleware/security");

const neobrain = require("./routes/neobrain");
const gamesRoutes = require("./routes/games");
const adminRoutes = require("./routes/admin");
const seoFiles = require("./controllers/seoFilesController");

const app = express();
app.disable("x-powered-by"); // не светим стек наружу (Express) — мелочь, но зачем
app.enable("etag");          // сильный ETag глобально (обычно и так включён)

// По какому Host отдаём игровую студию, а по какому — SaaS. Вынесено сюда
// (было ниже, у корневого "/"), потому что теперь используется и для
// Служебные: sitemap.xml/robots.txt — им тоже нужно понимать, какой сайт открыт.
// PWA-манифест по корневому адресу: часть браузеров и валидаторов ищет его
// строго на /manifest.json, поэтому отдаём тот же файл, что и на /static/.
app.get("/manifest.json", (_req, res) => res.redirect(301, "/static/neobrain/site.webmanifest"));
function isGamesHost(req) {
  const host = (req.hostname || "").toLowerCase();
  return config.hostsGames.some((h) => host === h || host.endsWith("." + h));
}

// Шаблонизатор EJS (простой SSR, без тяжёлых фронт-фреймворков).
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Базовые middleware.
app.set("trust proxy", 1); // за nginx — доверяем X-Forwarded-* (правильный req.ip)
// Файловый менеджер IDE принимает до 2 МБ UTF-8 (JSON-экранирование даёт запас),
// агент — до 3 картинок data-URL (~5 МБ в JSON), остальные API — строгий 1 МБ.
app.use("/api/ide", express.json({ limit: "3mb" }));
app.use("/api/projects", express.json({ limit: "3mb" }));
app.use("/api/agent", express.json({ limit: "6mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(securityHeaders);
app.use(csrfIssue);
app.use(loadUser); // прикрепляет req.user (SSO)
// Режим техработ: закрывает сайт от клиентов, оставляя вход/health/staff.
// Включается файлом /data/sites/.maintenance (см. middleware/maintenance.js).
app.use(require("./middleware/maintenance").maintenance);
app.use((req, res, next) => {
  res.locals.legal = config.legal;
  // VK Pixel (Top.Mail.Ru ретаргетинг): id из env. Пусто → пиксель не рендерится
  // (head.ejs проверяет vkPixelId), сайт работает без интеграции как раньше.
  // C3: у игровой студии СВОЙ пиксель (config.vk.pixelGamesId / VK_PIXEL_GAMES_ID),
  // чтобы аудитории neobrain.site и 5mb2.ru не смешивались. Не задан → фолбэк
  // на общий pixelId (старое поведение).
  const isGames = isGamesHost(req);
  res.locals.vkPixelId = (isGames ? config.vk.pixelGamesId || config.vk.pixelId : config.vk.pixelId) || "";
  // Яндекс.Метрика: раздельные счётчики по сайтам — neobrain.site (metrikaId /
  // YANDEX_METRIKA_ID) и 5mb2.ru (metrikaGamesId / YANDEX_METRIKA_GAMES_ID).
  // Пусто у конкретного сайта → аналитика для него не рендерится.
  res.locals.ymId = isGames
    ? config.yandex.metrikaGamesId || ""
    : config.yandex.metrikaId || "";
  // Яндекс.Вебмастер: код верификации домена (мета-тег yandex-verification в
  // head.ejs). Раздельные: neobrain.site (verifyNeobrain) и 5mb2.ru
  // (verifyGames). Пусто → мета-тег не рендерится.
  res.locals.yandexVerify = isGames
    ? config.yandex.verifyGames || ""
    : config.yandex.verifyNeobrain || "";
  // Google Search Console: код верификации домена (мета-тег
  // google-site-verification в head.ejs). Раздельные: neobrain.site
  // (verifyNeobrain) и 5mb2.ru (verifyGames). Пусто → мета-тег не рендерится.
  res.locals.googleVerify = isGames
    ? config.google.verifyGames || ""
    : config.google.verifyNeobrain || "";
  next();
});

// Событийная аналитика: page_view для HTML-навигаций (пишет в фоне).
app.use(trackPageView);

// SEO: canonical на КАЖДОЙ странице без правки каждого route — собственный же
// SEO-аудит (/neobrain/seo) нашёл, что ни одна страница его не отдавала.
app.use((req, res, next) => {
  res.locals.canonicalUrl = `${req.protocol}://${req.get("host")}${req.originalUrl.split("?")[0]}`;
  res.locals.currentPath = req.path; // для подсветки активного пункта меню
  // Вся админка — приватная зона, закрываем от индексации (head.ejs → noindex).
  if (req.path === "/admin" || req.path.startsWith("/admin/")) res.locals.noindex = true;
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
// Файлы с query-версией (?v=N) неизменяемы (URL меняется при каждом бампе) →
// им можно смело отдавать длинный immutable-кэш (1 год). express.static не видит
// query-строку, поэтому middleware ставит флаг, а setHeaders (который вызывается
// уже при отдаче файла и перезаписывает Cache-Control) его учитывает.
app.use("/static", (req, res, next) => {
  res.locals.__vCached = /\?v=\d+/.test(req.originalUrl);
  next();
});
// STATIC_CACHE=dev — отключает долгий кэш статики (?v=N immutable / max-age).
// Удобно в период разработки: правки JS/CSS видны сразу, ?v= бампать не надо.
// STATIC_CACHE=prod (или не задан) — обычное поведение (1 год для ?v=N, 1 день иначе).
const STATIC_CACHE_MODE = process.env.STATIC_CACHE === "dev" ? "dev" : "prod";
const cacheControl = (res, v) => res.set("Cache-Control", v);
const staticOpts = {
  maxAge: "1d", etag: true,
  setHeaders: (res, path) => {
    // HTML-страницы (index.html у игр и т.п.) — НЕ кэшируем надолго.
    // Иначе Cloudflare/браузер залипают на старую версию после деплоя до суток,
    // и правки разметки/подключения скриптов не видны пользователю. Файл .html
    // на сервере перезаписывается атомарно — свежесть гарантируется etag/Last-Mod.
    if (path && path.endsWith(".html")) {
      return cacheControl(res, "no-cache, must-revalidate");
    }
    if (STATIC_CACHE_MODE === "dev") {
      return cacheControl(res, "no-store, no-cache, must-revalidate");
    }
    if (res.locals.__vCached) return cacheControl(res, "public, max-age=31536000, immutable");
    return cacheControl(res, "public, max-age=86400, must-revalidate");
  },
};
// .webmanifest: браузеры требуют валидного MIME и не кешируют без Cache-Control.
// Важно: immutable/?v= имеет приоритет, для .webmanifest без ?v= — 3600, для
// остальной статики neobrain — прежний 86400 (не сбиваем до 3600, как было).
// Важно: MIME ставим ТОЛЬКО для .webmanifest. Если ставить application/manifest+json
// для всей папки (как было), то с глобальным X-Content-Type-Options: nosniff
// (middleware/security.js) браузер отказывается применять CSS/JS/картинки →
// neobrain.site выглядел «голым» (текст без стилей). express.static сам отдаёт
// корректный Content-Type для остальных файлов.
const manifestOpts = { ...staticOpts, setHeaders: (res, path) => {
  if (path.endsWith(".webmanifest")) res.set("Content-Type", "application/manifest+json");
  if (STATIC_CACHE_MODE === "dev") return cacheControl(res, "no-store, no-cache, must-revalidate");
  if (res.locals.__vCached) return cacheControl(res, "public, max-age=31536000, immutable");
  return cacheControl(res, path.endsWith(".webmanifest") ? "public, max-age=3600" : "public, max-age=86400, must-revalidate");
} };
app.use("/static/neobrain", express.static(path.join(__dirname, "public/neobrain"), manifestOpts));
app.use("/static/games", express.static(path.join(__dirname, "public/games"), staticOpts));
app.use("/static/admin", express.static(path.join(__dirname, "public/admin"), staticOpts));

// Критический CSS: минифицированный файл стилей читается один раз при старте и
// встраивается прямо в <head>. Это убирает render-blocking запрос стилей:
// браузер рисует первый экран сразу, не дожидаясь отдельного CSS-файла.
const fs = require("fs");
const criticalCss = {};
for (const site of ["neobrain", "games"]) {
  try {
    // 2026-10-25: отключено. style.min.css собирается вручную (нет clean-css в CI),
    // правишь style.css — забываешь пересобрать → в HTML уходит СТАРЫЙ CSS.
    // Надёжнее: <link style.css?v=N> с кэш-бастером (см. head.ejs).
    // criticalCss[site] = fs.readFileSync(path.join(__dirname, "public", site, "css", "style.min.css"), "utf8");
    criticalCss[site] = "";
  } catch (e) {
    criticalCss[site] = "";
  }
}
app.use((req, res, next) => { res.locals.criticalCss = criticalCss; next(); });

// Опубликованные клиентские проекты (см. очередь "deploy" в services/worker).
// В проде (DEPLOY_SANDBOX_MODE=container) — это ПРОКСИ в изолированный
// Docker-контейнер сайта, не прямая раздача файлов процессом web. См.
// deployProxy.js и neobrain/DEPLOY_SANDBOX.md.
app.use("/p", require("./deployProxy"));

// Загруженные админом файлы (обложки игр, APK/IPA билды) — см. uploadController.js.
app.use("/uploads", express.static(process.env.UPLOADS_ROOT || "/data/uploads", staticOpts));

// Проверка живости для healthcheck/nginx.
app.get("/health", (_req, res) => res.json({ ok: true, service: "web" }));

// --- Статус-страница (status.neobrain.site): отдельные health по сервисам -----
// Каждый эндпоинт ВСЕГДА отвечает 200 + { ok, ... }: даже при сбое status-страница
// получает JSON с причиной (иначе fetch падал бы в .catch и терялись детали).
// ok:false → на странице статус «ВНИМАНИЕ/НЕДОСТУПЕН». Проверки мягкие: каждая
// ловит свои исключения, чтобы сбой одного сервиса не ронял весь health.
const healthBase = (service) => ({
  ok: true,
  service,
  uptime_s: Math.round(process.uptime()), // живость контейнера web (для uptime %)
  ts: new Date().toISOString(),
});

async function healthRedis() {
  try {
    const { connection } = require("./queue");
    const pong = await connection.ping();
    return pong === "PONG";
  } catch (e) {
    return false;
  }
}

async function healthDb() {
  try {
    const prisma = require("./db");
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (e) {
    return false;
  }
}

// ИИ-агент: очередь ответов LLM (Redis) + БД пользователей/проектов.
app.get("/health/agent", async (_req, res) => {
  const [redis, db] = await Promise.all([healthRedis(), healthDb()]);
  res.json({ ...healthBase("agent"), ok: redis && db, redis, db });
});

// Деплой: очередь задач деплоя живёт в Redis (services/worker).
app.get("/health/deploy", async (_req, res) => {
  const redis = await healthRedis();
  let queue = null;
  try {
    const { queues } = require("./queue");
    queue = await queues.deploy.getJobCounts("waiting", "active", "failed", "delayed");
  } catch (e) { /* очередь недоступна — health всё равно ответит */ }
  res.json({ ...healthBase("deploy"), ok: redis, redis, queue });
});

// SEO: SEO-аудит и генерация sitemap читают БД.
app.get("/health/seo", async (_req, res) => {
  const db = await healthDb();
  res.json({ ...healthBase("seo"), ok: db, db });
});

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
// sitemap_index.xml — обёртка над sitemap.xml (см. seoFilesController.sitemapIndex).
app.get("/sitemap_index.xml", (req, res, next) => {
  req.isGamesHost = isGamesHost(req);
  seoFiles.sitemapIndex(req, res, next);
});

const paymentC = require("./controllers/paymentController");
const ah = require("./utils/asyncHandler");

// Robokassa Result URL — без CSRF (внешний POST от Robokassa).
app.post("/api/payments/robokassa/result", ah(paymentC.robokassaResult));
app.get("/api/payments/robokassa/result", ah(paymentC.robokassaResult));

// VK Payment notifications для игры «Океан 2048» (get_item / order_status_change).
// Внешний POST от VK — без CSRF; подлинность проверяется по подписи в контроллере.
app.post("/api/payments/vk/notify", ah(require("./controllers/vkPaymentsController").notify));

// Внутренний webhook: воркер сообщает о завершении фоновой задачи (деплой,
// SEO-аудит) — web шлёт письмо владельцу через mailer. Токен в заголовке
// (TASK_NOTIFY_TOKEN), роут НЕ требует сессии/CSRF — это сервис-сервис.
app.post("/api/webhook/task-done", ah(require("./controllers/taskNotifyController").taskDone));

// Клиентская событийная аналитика: приём событий со страниц (beacon).
app.post("/api/analytics/event", rateLimit({ windowSec: 60, max: 120 }), ah(require("./controllers/analyticsController").record));
// CORS для beacon'а клиентских сайтов (2026-10-25). Браузер шлёт preflight
// (Content-Type: application/json), а запрос идёт с чужого origin
// (https://<slug>.neobrain.site → https://neobrain.site). Без этого
// preflight получает 404 и POST блокируется. Безопасно: beacon не несёт
// куки (credentials: omit), CSRF уже исключён для этого пути.
app.options("/api/analytics/track", (req, res) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  });
  res.status(204).end();
});
app.use("/api/analytics/track", (req, res, next) => {
  res.set("Access-Control-Allow-Origin", "*");
  next();
});
app.post("/api/analytics/track", rateLimit({ windowSec: 60, max: 120 }), ah(require("./controllers/projectAnalyticsController").track));

// --- Общий REST API и админка (одинаковы для обоих доменов) ------------------
// adminRoutes должен идти ПЕРЕД neobrain.api, потому что в нём есть
// /api/admin/* роуты. neobrain.api не знает про /api/admin/* и вернёт 404.
app.use("/api/game", require("./routes/gameAnalytics"));
app.use("/", adminRoutes);
app.use("/api", neobrain.api);

// Устранение дублей главной страницы (SEO, Яндекс.Вебмастер):
// один и тот же контент доступен по нескольким URL, а в sitemap.xml
// канонические адреса — https://neobrain.site/neobrain (SaaS) и
// https://5mb2.ru/ (игры). Редиректим дубли на канон, чтобы не делить
// ссылочный вес и не плодить near-duplicate в индексе. Блок стоит ДО
// монтирования роутеров /neobrain и /games — иначе префиксы перехватят
// запросы раньше и редирект не сработает.
app.use((req, res, next) => {
  if (isGamesHost(req)) {
    // Игровой хост: /games → каноническая главная /
    if (req.path === "/games") return res.redirect(301, "/");
    return next();
  }
  // SaaS-хост: / и /neobrain/ → канон /neobrain (без слэша)
  // Редирект с / → /neobrain убран 2026-10-24: теперь / = Splash
  // (гость — лого+вход, авторизованный — редирект на /neobrain в pages.js).
  return next();
});

// --- Явные префиксы (всегда работают, удобно локально) ----------------------
app.use("/neobrain", neobrain.pages);
app.use("/games", gamesRoutes.pages);
// Игровой API 5mb2 (auth игроков, будущие платежи). Отдельный префикс
// /games-api, чтобы не пересекаться с /api (тот целиком у neobrain.api).
app.use("/games-api", gamesRoutes.vkApi);
app.use("/games-api", gamesRoutes.api);
app.use("/s", require("./routes/siteRoutes")); // страницы уровня сайта (dashboard, analytics)

// --- Корень «/» и игровые маршруты отдаём по домену -------------------------
// Раньше здесь был только gamesRoutes.handle() — обработчик ОДНОЙ главной,
// поэтому на игровом хосте /catalog, /releases, /blog, /about, /game/:slug,
// /requisites и остальные страницы студии работали ТОЛЬКО под префиксом
// /games/* (а напрямую с 5mb2.ru отдавали 404). Теперь для игрового хоста
// монтируем ВЕСЬ роутер студии в корень: запросы, которые он не обработал
// (/api/*, /neobrain/* и т.п.), уже ушли в свои обработчики выше, сюда же
// доходит только то, что не совпало, — и не-игровые хосты продолжают на
// SaaS-главную ниже.
app.use((req, res, next) => {
  if (isGamesHost(req)) return gamesRoutes.pages(req, res, next); // 5mb2 → вся студия
  return next(); // не-игровой хост → SaaS ниже
});
app.use("/", (req, res, next) => neobrain.pages(req, res, next)); // иначе → SaaS (splash или лендинг)

// Браузеры и часть краулеров запрашивают /favicon.ico в корне, даже если
// в <head> указан /static/... — отдаём тот же файл без 404.
app.get("/favicon.ico", (req, res, next) => {
  if (!String(req.hostname || "").includes("neobrain")) return next();
  res.redirect(301, "/static/neobrain/img/favicon.ico");
});
app.get("/apple-touch-icon.png", (req, res, next) => {
  if (!String(req.hostname || "").includes("neobrain")) return next();
  res.redirect(301, "/static/neobrain/img/apple-touch-icon.png");
});

// 404 и обработчик ошибок.
// Страница «не найдено» — по сайту: 5mb2.ru (или путь /games) → игровая тема,
// иначе — SaaS-тема. Раньше всегда отдавался neobrain-шаблон даже на 5mb2.ru.
app.use(ah(async (req, res) => {
  const isGames = req.path === "/games" || req.path.startsWith("/games/") || isGamesHost(req);
  const base = {
    title: "404",
    user: req.user,
    site: isGames ? "games" : "neobrain",
    description: "Страница не найдена — перейдите на главную",
  };
  // На игровом сайте 404 использует каталог игр: поиск по названиям (инлайн
  // в JS) и «популярные игры». Ошибка БД не должна ломать саму 404 — ловим.
  if (isGames) {
    try {
      const { catalog } = require("./controllers/gamesController");
      base.games = await catalog();
    } catch (e) {
      console.error("[web] 404: каталог игр недоступен:", e.message);
    }
  }
  res.status(404).render(isGames ? "games/404" : "partials/404", base);
}));
app.use((err, req, res, next) => {
  console.error("[web] ошибка:", err);
  // Ответ уже начат (SSE /api/agent/run/stream, прокси сайтов клиентов):
  // res.status().json() бросит ERR_HTTP_HEADERS_SENT. Отдаём ошибку дальше,
  // чтобы Express просто разорвал соединение, а не упал в обработчике.
  if (res.headersSent) return next(err);
  // Алерт админу о 5xx (VK), не чаще одного раза в 5 минут на тип ошибки.
  try {
    const redis = require("./redis");
    const { sendAdminAlert } = require("./notify");
    const key = "alert:5xx:" + String(err.code || err.name || "error").slice(0, 40);
    redis.set(key, "1", "EX", 300, "NX").then((ok) => {
      if (ok !== "OK") return;
      const where = `${req.method} ${req.originalUrl}`.slice(0, 160);
      const text = (err.message || String(err)).slice(0, 300);
      sendAdminAlert(`💥 5xx на NeoBrain\n${where}\n${text}`).catch(() => {});
    }).catch(() => {});
  } catch (e) { /* алерт не должен ломать ответ */ }
  const wantsHtml = !req.path.startsWith("/api/") && req.accepts(["html", "json"]) === "html";
  if (!wantsHtml) return res.status(500).json({ error: "внутренняя ошибка сервера" });
  try {
    return res.status(500).render("partials/500", {
      title: "500 — NeoBrain",
      user: req.user,
      site: "neobrain",
      _site: "neobrain",
      _layout: "app",
      activeSite: null,
      sites: [],
      currentPath: "",
    });
  } catch (renderErr) {
    console.error("[web] 500 render:", renderErr.message);
    return res.status(500).json({ error: "внутренняя ошибка сервера" });
  }
});

module.exports = app;
