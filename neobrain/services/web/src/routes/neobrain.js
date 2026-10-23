// =============================================================================
//  Роуты SaaS neobrain: страницы (SSR через EJS) + REST API.
//  Страницы:  /neobrain, /neobrain/plans, /neobrain/login, /neobrain/cabinet,
//             /neobrain/projects, /neobrain/chat, /neobrain/seo, /neobrain/reports
//  API:       /api/auth/*, /api/projects, /api/agent/*, /api/seo/*
// =============================================================================
const express = require("express");
const prisma = require("../db");
const router = express.Router();

// res.locals.site — доступен во всех инклюдах (см. games.js для контекста).
router.use((req, res, next) => {
  res.locals.site = "neobrain";
  next();
});

// Служебные страницы (вход, личный кабинет, отчёты) не должны попадать в
// индекс поисковиков — это приватная зона. head.ejs читает res.locals.noindex
// и отдаёт <meta name="robots" content="noindex, nofollow">.
router.use((req, res, next) => {
  const priv = ["/login", "/forgot-password", "/reset-password", "/cabinet", "/projects", "/reports", "/seo", "/integrations"];
  if (priv.some((p) => req.path === p || req.path.startsWith(p + "/"))) {
    res.locals.noindex = true;
  }
  next();
});

const authC = require("../controllers/authController");
const agentC = require("../controllers/agentController");
const agentStatsC = require("../controllers/agentStatsController");
const errorC = require("../controllers/errorController");
const seoC = require("../controllers/seoController");
const projC = require("../controllers/projectController");
const learnC = require("../controllers/learnController");
const leadC = require("../controllers/leadController");
const reviewC = require("../controllers/reviewController");
const subC = require("../controllers/subscriptionController");
const llm = require("../llm");
const supportC = require("../controllers/supportController");
const reportC = require("../controllers/reportController");
const projFilesC = require("../controllers/projectFilesController");
const paymentC = require("../controllers/paymentController");
const agentSettingsC = require("../controllers/agentSettingsController");
const llmSettings = require("../llmSettings");
const githubC = require("../controllers/githubController");
const siteGenC = require("../controllers/siteGeneratorController");
const showcaseC = require("../controllers/showcaseController");
const leaderboardC = require("../controllers/leaderboardController");
const vkC = require("../controllers/vkOauthController");
const vkAppC = require("../controllers/vkAppController");
const yandexC = require("../controllers/yandexOauthController");
const referral = require("../utils/referral");
const apiKeyC = require("../controllers/apiKeyController");
const integC = require("../controllers/integrationController");

const { requireAuth } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { csrfCheck } = require("../middleware/security");
const { rateLimit, enforceQuota, requireBalance } = require("../middleware/quota");
const { chatTierGate, enforceTokenQuota } = require("../middleware/chatQuota");
const ah = require("../utils/asyncHandler");
const blogPosts = require("../blogPosts");
const { getApprovedReviews } = require("../utils/reviewsHelper");
const { reviewSchema } = require("../utils/schema");

// Баланс проверяем ТОЛЬКО у платных подписчиков — гость и бесплатный
// аккаунт используют принудительно бесплатную модель (chatQuota.js), для
// них требовать пополненный баланс было бы противоречием самой идее
// "N бесплатных запросов в день".
function requireBalanceIfPaid(req, res, next) {
  if (req.chatTier !== "paid") return next();
  return requireBalance(0.01)(req, res, next);
}

// --- Публичные страницы -----------------------------------------------------
// Главная — SEO-требования по ТЗ (часть 1, стр. 1): title с целевым запросом
// «ии-агент для правок сайта» + «деплой» + «seo-аудит бесплатно».
router.get("/", ah(async (req, res) => {
  const reviews = await getApprovedReviews("uslugi", 10);
  const reviewSchemaObj = reviewSchema({
    reviews,
    itemName: "NeoBrain — ИИ-агент для правок сайта, деплой и SEO-аудит",
    itemUrl: "https://neobrain.site/neobrain",
  });
  res.render("neobrain/home", {
    title: "ИИ-агент для правок сайта — правки и деплой за минуты | NeoBrain",
    description: "Опишите задачу по-русски: ИИ-агент внесёт правку в код, соберёт и выложит сайт за минуты. 100 ₽ на баланс после входа, без абонемента.",
    user: req.user,
    reviews,
    reviewSchemaJson: reviewSchemaObj ? JSON.stringify(reviewSchemaObj) : null,
  });
}));
// Страница 2 по ТЗ — конверсионный лендинг ИИ-агента под семантику
// «ии для правок сайта», «ии-агент для сайта», «нейросеть для правок кода».
router.get("/agent", (req, res) => res.render("neobrain/agent", {
  title: "ИИ-агент для правок сайта — правки кода за минуты | NeoBrain",
  description: "Опишите задачу по-русски — ИИ-агент внесёт правку в код, покажет diff и задеплоит. 3 бесплатных запроса в день, цена известна до старта.",
  user: req.user,
}));
// Страница 3 по ТЗ — конверсионный лендинг деплоя под семантику
// «деплой сайта из git/github», «выложить сайт в один клик», «деплой react».
router.get("/deploy", (req, res) => res.render("neobrain/deploy", {
  title: "Деплой сайта из git — публикация сайта в один клик | NeoBrain",
  description: "Деплой сайта из GitHub или ZIP-архива в один клик: лендинги, React-приложения и HTML5-игры. Без настройки сервера и SSH. Первый деплой бесплатно.",
  user: req.user,
}));
// Страница 8 по ТЗ — блог NeoBrain под целевые запросы («как сделать сайт без
// программиста», «деплой из github», «бесплатный seo-аудит», «capacitor»).
router.get("/blog", (req, res) => {
  const posts = blogPosts.allPosts();
  res.render("neobrain/blog", {
    title: "Блог NeoBrain — сайты, деплой и SEO",
    description: "Статьи о создании сайтов без программиста, деплое из GitHub, SEO-аудите и обучении программированию от NeoBrain.",
    user: req.user,
    posts,
  });
});
router.get("/blog/:slug", (req, res) => {
  const post = blogPosts.postBySlug(req.params.slug);
  // 404-вьюха для хоста neobrain — partials/404 (см. app.js isGamesHost-ветку).
  if (!post) return res.status(404).render("partials/404", { title: "Статья не найдена", user: req.user });
  const plain = (post.body || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  res.render("neobrain/blog-post", {
    title: `${post.title} — блог NeoBrain`,
    description: (post.description || plain).slice(0, 160),
    user: req.user,
    post,
  });
});
router.get("/plans", ah(async (req, res) => {
  const reviews = await getApprovedReviews("uslugi", 10);
  // reviewSchemaJson НЕ передаём: на /plans свой Product с AggregateOffer + aggregateRating
  // (см. plans.ejs), иначе конфликт двух Product с разными рейтингами.
  res.render("neobrain/plans", {
    title: "Тарифы NeoBrain",
    description: "Тарифы NeoBrain: Free, Starter, Pro. Оплата за действие, без подписки «на всякий случай».",
    user: req.user,
    reviews,
  });
}));
router.get("/uslugi", ah(async (req, res) => {
  const reviews = await getApprovedReviews("uslugi", 10);
  const reviewSchemaObj = reviewSchema({
    reviews,
    itemName: "NeoBrain — SEO-продвижение под ключ",
    itemUrl: "https://neobrain.site/neobrain/uslugi",
  });
  res.render("neobrain/uslugi", {
    title: "SEO-продвижение под ключ — NeoBrain",
    description: "SEO-аудит, продвижение и Local SEO для бизнеса от NeoBrain. Фикс-цены от 29 000 ₽, отчёт по итогам работы.",
    user: req.user,
    reviews,
    reviewSchemaJson: reviewSchemaObj ? JSON.stringify(reviewSchemaObj) : null,
  });
}));
// Витрина примеров — живые сайты, созданные ИИ (демо «Кофейня Утро» на utro.neobrain.site).
router.get("/examples", (req, res) => res.render("neobrain/examples", {
  title: "Примеры сайтов, созданных ИИ — NeoBrain",
  description: "Живые примеры сайтов, созданных ИИ на NeoBrain: кофейня «Утро» и другие. Открывайте и создавайте свой за 30 секунд.",
  user: req.user,
}));
// Один общий аккаунт на оба продукта — но кнопка «Вход» на 5mb2.ru раньше
// вела на эту же страницу с брендингом NeoBrain (светлая тема, чужой логотип)
// поверх тёмно-зелёной игровой темы, что выглядело как переход на другой
// сайт. ?from=games сохраняет визуальный контекст, откуда пришёл пользователь.
router.get("/login", (req, res) => {
  const fromGames = req.query.from === "games";
  // Реф-программа (§4.3): если человек открыл /login?ref=КОД — запоминаем код
  // в httpOnly-куке nb_ref. Так реф-связь «доживёт» до регистрации и переживёт
  // OAuth-потоки (VK/Яндекс редиректят на свой домен и обратно). Кука одноразовая:
  // очищается при успешной регистрации (см. authController.register и OAuth).
  const ref = typeof req.query.ref === "string" ? req.query.ref.trim().toUpperCase().slice(0, 32) : "";
  if (ref && !req.user) {
    res.cookie("nb_ref", ref, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.secure,
      maxAge: 7 * 24 * 60 * 60 * 1000, // неделя — если решит зарегистрироваться позже
    });
  }
  res.render("neobrain/login", {
    title: fromGames ? "Вход — 5MB2 GAMES" : "Вход в NeoBrain",
    site: fromGames ? "games" : "neobrain",
    user: req.user,
    // Текущий реф-код: auth.js подставит его в скрытое поле формы регистрации
    // (и отправит в теле запроса). Если ?ref= не было, берём из куки.
    ref: ref || (req.cookies && req.cookies.nb_ref ? req.cookies.nb_ref : ""),
    // Кнопка «Войти через VK» (виджет VK ID SDK) показывается только если
    // OAuth настроен на сервере (VK_APP_ID + VK_REDIRECT_URI) — иначе скрыта.
    // vkPublic — публичные параметры для виджета (appId, redirectUri, sdkUrl).
    vkConfigured: require("../vk-oauth").oauthConfigured(),
    vkPublic: require("../vk-oauth").getPublicConfig(),
    // Кнопка «Войти через Яндекс» — по тем же правилам graceful degradation
    // (YANDEX_CLIENT_ID + YANDEX_CLIENT_SECRET + YANDEX_REDIRECT_URI). Кнопка
    // открывает серверный authorization code flow: GET /api/yandex/auth-url →
    // oauth.yandex.ru → /api/yandex/callback. yandexPublic — публичные параметры
    // (clientId, redirectUri), без clientSecret; поток строит сервер.
    yandexConfigured: require("../yandex-oauth").oauthConfigured(),
    yandexPublic: require("../yandex-oauth").getPublicConfig(),
  });
});
// Восстановление пароля — раньше отсутствовало полностью.
router.get("/forgot-password", (req, res) =>
  res.render("neobrain/forgot-password", { title: "Восстановление пароля — NeoBrain", user: req.user })
);
router.get("/reset-password", (req, res) =>
  res.render("neobrain/reset-password", {
    title: "Новый пароль — NeoBrain",
    user: req.user,
    token: typeof req.query.token === "string" ? req.query.token : "",
  })
);
// VK Mini App — страница встраивается в iframe vk.com (снимаем X-Frame-Options
// прямо в контроллере). Публичная: вход происходит по launch params VK, а не по
// паролю. Если подпись не сошлась или приложение не настроено — показываем
// понятную заглушку вместо кабинета.
router.get("/vk-app", ah(vkAppC.page));

// --- Страницы личного кабинета (нужен вход) ---------------------------------
// Кабинет: для старых аккаунтов (созданных до реф-программы) довыдаём реф-код
// и ссылку здесь же — чтобы блок «Приведи друга» был у всех, а не только у
// новых пользователей. ensureReferral обновляет user в БД и возвращает его.
router.get("/cabinet", requireAuth, ah(async (req, res) => {
  const user = await referral.ensureReferral(req.user, `${req.protocol}://${req.get("host")}`);
  // projectCount — для onboarding hero (новый юзер vs опытный).
  const projectCount = await prisma.project.count({ where: { ownerId: user.id } });
  res.render("neobrain/cabinet", { title: "Кабинет", user, projectCount });
}));
router.get("/projects", requireAuth, ah(async (req, res) => {
  const projectCount = await prisma.project.count({ where: { ownerId: req.user.id } });
  res.render("neobrain/projects", { title: "Проекты", user: req.user, projectCount });
}));
// API-ключи и документация публичного API для интеграций (ТЗ п.5).
router.get("/integrations", requireAuth, (req, res) => res.render("neobrain/integrations", { title: "API для интеграций", user: req.user }));
// Доступен и гостю — демо-режим 3 запроса/день (см. middleware/chatQuota.js).
// ah() — без него упавший await (напр. БД на секунду недоступна) валил бы
// ВЕСЬ web-процесс для всех пользователей разом, см. комментарий в index.js.
router.get(
  "/chat",
  ah(async (req, res) => {
    const chatPlan = req.user ? await subC.getActivePlan(req.user.id) : null;
    // Пользовательские настройки чата (модель, температура, тон, диалог) —
    // для инициализации панели настроек без лишнего запроса с фронта.
    const chatSettings = req.user ? await agentSettingsC.getUserSettings(req.user.id) : null;
    res.render("neobrain/chat", {
      title: "ИИ-агент для правок кода — NeoBrain",
      description: "Опишите задачу словами — ИИ-агент ответит в чате и внесёт правку в код в виде diff. Цена видна заранее, 3 бесплатных запроса в день без регистрации.",
      user: req.user,
      chatPlan,
      chatSettings,
      llmSettings: {
        internal: llmSettings.get(),
        availableModels: await (async () => {
          // Статусы доступности моделей берём из llm-gateway (cache 30s).
          const status = await llm.getModelsStatus().catch(() => null);
          const statusMap = new Map((status || []).map((s) => [s.id, s]));
          return Object.entries(llmSettings.AVAILABLE_MODELS).map(([id, label]) => {
            const st = statusMap.get(id);
            return {
              id,
              label,
              available: st ? st.available !== false : true,
              reason: st ? st.reason : null,
            };
          });
        })(),
      },
    });
  })
);
router.get("/seo", requireAuth, (req, res) => res.render("neobrain/seo", { title: "SEO-аудит", user: req.user }));
router.get("/seo-tools", (req, res) =>
  res.render("neobrain/seo-tools", {
    title: "SEO-аудит сайта бесплатно — 8 проверок онлайн | NeoBrain",
    description:
      "Проверьте сайт по 8 параметрам: title, description, H1, Open Graph, UTM, robots, sitemap. Бесплатно и без регистрации. Нужен результат — продвижение под ключ.",
    user: req.user,
  })
);
router.get("/guides/first-apk", (req, res) =>
  res.render("neobrain/guides-first-apk", {
    title: "Видео-гайд: первый APK на телефоне — NeoBrain Learn",
    description:
      "Пошаговый гайд Capacitor: подготовка веба, cap init, Android Studio, Internal testing в Google Play.",
    user: req.user,
  })
);
// Публичная страница вопросов-ответов — доступна без входа, не только из админки.
router.get("/faq", ah(supportC.faqPage));

// Юридические страницы — обязательны для подключения ЛЮБОГО платёжного
// провайдера (ЮKassa/Robokassa/Prodamus и т.п. проверяют их при регистрации
// продавца), общие для neobrain.site и 5mb2.ru (один и тот же продавец).
const config = require("../config");
router.get("/oferta", (req, res) => res.render("neobrain/legal-oferta", {
  title: "Публичная оферта", user: req.user, legal: config.legal,
  description: "Условия оказания услуг NeoBrain и 5MB2 GAMES.",
}));
router.get("/privacy", (req, res) => res.render("neobrain/legal-privacy", {
  title: "Политика конфиденциальности", user: req.user, legal: config.legal,
  description: "Как обрабатываются персональные данные на NeoBrain и 5MB2 GAMES.",
}));
router.get("/refund", (req, res) => res.render("neobrain/legal-refund", {
  title: "Условия возврата средств", user: req.user, legal: config.legal,
  description: "Условия и порядок возврата средств за услуги NeoBrain и 5MB2 GAMES.",
}));
router.get("/requisites", (req, res) => res.render("neobrain/legal-requisites", {
  title: "Реквизиты продавца", user: req.user, legal: config.legal, site: "neobrain",
  description: "Реквизиты продавца (самозанятый) NeoBrain и 5MB2 GAMES: ИНН, адрес, банковские реквизиты для выплат.",
}));
// «О сервисе» — отдельная публичная страница. Раньше ссылка в футере «О сервисе»
// вела на главную /neobrain (которая рендерит ту же home.ejs), что не отвечало
// ожиданиям: отдельного описания сервиса не было. Теперь есть своя страница.
router.get("/about", (req, res) => res.render("neobrain/about", {
  title: "О сервисе NeoBrain — деплой, SEO, ИИ-агент, обучение",
  description: "NeoBrain — экосистема 5MB2 Digital: деплой сайтов на ИИ, бесплатные SEO-инструменты, ИИ-агент для правок кода и обучение разработке. Один аккаунт — все продукты.",
  user: req.user,
}));
router.get("/payment/success", paymentC.paymentSuccess);
router.get("/payment/fail", paymentC.paymentFail);
router.get("/reports", requireAuth, (req, res) => res.render("neobrain/reports", { title: "Отчёты", user: req.user }));
router.get("/learn", ah(learnC.learnHome));
router.get("/learn/:slug/:lessonSlug", ah(learnC.lessonPage));
router.get("/learn/:slug", ah(learnC.coursePage));

// =============================================================================
//  REST API. Всё изменяющее — под CSRF-проверкой и rate-limit.
// =============================================================================
const api = express.Router();
api.use(csrfCheck); // защита от CSRF на всех POST/PUT/DELETE

// --- Авторизация ---
api.post("/auth/register", rateLimit({ windowSec: 60, max: 10 }), validate(authC.registerSchema), ah(authC.register));
api.post("/auth/login", rateLimit({ windowSec: 60, max: 10 }), validate(authC.loginSchema), ah(authC.login));
api.post("/auth/logout", ah(authC.logout));
api.get("/auth/me", ah(authC.me));
// Восстановление пароля — жёсткий rate-limit против перебора чужих email
// и спама письмами/алертами админу.
api.post(
  "/auth/forgot-password",
  rateLimit({ windowSec: 3600, max: 5 }),
  validate(authC.forgotPasswordSchema),
  ah(authC.forgotPassword)
);
api.post(
  "/auth/reset-password",
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.resetPasswordSchema),
  ah(authC.resetPassword)
);
api.post(
  "/auth/change-password",
  requireAuth,
  rateLimit({ windowSec: 3600, max: 10 }),
  validate(authC.changePasswordSchema),
  ah(authC.changePassword)
);

// --- Проекты ---
api.get("/projects", requireAuth, ah(projC.list));

// Онбординг: должен ли показать поздравление «первый сайт готов».
// Условие: у пользователя есть >=1 проект, деплой успешен (status=live),
// и ещё не поздравляли.
api.get("/onboarding/status", requireAuth, ah(async (req, res) => {
  const [count, firstLive, user] = await Promise.all([
    prisma.project.count({ where: { ownerId: req.user.id } }),
    prisma.project.findFirst({
      where: { ownerId: req.user.id, status: "live" },
      orderBy: { lastDeployedAt: "desc" },
      select: { id: true, name: true, slug: true, published: true, deployUrl: true },
    }),
    prisma.user.findUnique({ where: { id: req.user.id }, select: { firstSiteCelebrated: true } }),
  ]);
  const siteUrl = firstLive && firstLive.slug
    ? `https://${firstLive.slug}.neobrain.site/`
    : null;
  res.json({
    ok: true,
    projectCount: count,
    shouldCelebrate: count > 0 && !!firstLive && !user?.firstSiteCelebrated,
    site: firstLive ? { name: firstLive.name, url: siteUrl, deployUrl: firstLive.deployUrl } : null,
  });
}));

// Онбординг: отметить, что поздравление показано (идемпотентно).
api.post("/onboarding/celebrate-first-site", requireAuth, ah(async (req, res) => {
  await prisma.user.update({
    where: { id: req.user.id },
    data: { firstSiteCelebrated: true },
  });
  res.json({ ok: true });
}));
api.post("/projects", requireAuth, validate(projC.createSchema), ah(projC.create));
api.post("/projects/:id/deploy", requireAuth, enforceQuota(), ah(projC.deploy));
// ZIP-аплоад готового сайта — альтернатива git-репозиторию (см. запрос:
// "до этого была область для загрузки zip"). csrfCheck (см. api.use выше)
// читает только заголовок X-CSRF-Token — с multipart/form-data это работает
// как обычно, фронтенд просто не должен трогать Content-Type сам (его ставит
// браузер с правильным boundary для FormData).
api.post("/projects/:id/deploy-zip", requireAuth, enforceQuota(), ah(projC.deployZip));
// Деплой "из коробки чата" — сайт собран прямо в папке проекта (worker,
// режим source:"local"): тот же пайплайн безопасности, без git-клона и ZIP.
api.post("/projects/:id/deploy-local", requireAuth, enforceQuota(), ah(projC.deployLocal));
api.post("/projects/:id/publish", requireAuth, ah(projC.publish));
api.post("/projects/:id/unpublish", requireAuth, ah(projC.unpublish));
// Генерация целого сайта по описанию (П.3): LLM возвращает JSON-мапу файлов,
// сервер пишет их в папку проекта и ставит деплой source:"local" (worker):
// тот же пайплайн безопасности, что и ручная сборка (watermark→validator→sandbox).
api.post(
  "/projects/:id/generate",
  requireAuth,
  enforceQuota(),
  rateLimit({ windowSec: 60, max: 10 }),
  validate(siteGenC.generateSchema),
  ah(siteGenC.generate)
);
// Текущее состояние проекта (статус деплоя, публичный URL, ошибки) — для UI.
api.get("/projects/:id/status", requireAuth, ah(projC.status));
api.get("/projects/:id/metrics", requireAuth, ah(projC.getMetrics));
api.get("/projects/:id/visits", requireAuth, ah(projC.getVisits));
api.get("/projects/:id/deploys", requireAuth, ah(projC.getDeploys));
// Удаление проекта (страница «Мои сайты»): запись БД + папка SITES_ROOT/<id>,
// а Sandbox-контейнер site-<id> снимает worker (задача action:"delete").
api.post("/projects/:id/rollback", requireAuth, ah(projC.rollback));
api.get("/projects/:id/domain", requireAuth, ah(projC.getDomain));
api.post("/projects/:id/domain", requireAuth, ah(projC.setDomain));
api.get("/projects/:id/memory", requireAuth, ah(projC.listMemory));
api.delete("/projects/:id/memory/:memId", requireAuth, ah(projC.deleteMemory));
api.get("/projects/:id/errors", requireAuth, ah(errorC.listErrors));
api.delete("/projects/:id", requireAuth, ah(projC.remove));

// --- Файлы проекта (IDE: дерево, чтение, сохранение) ---
api.get("/projects/:id/files", requireAuth, ah(projFilesC.listFiles));
api.get("/projects/:id/file", requireAuth, ah(projFilesC.readFile));
api.put("/projects/:id/file", requireAuth, validate(projFilesC.writeSchema), ah(projFilesC.writeFile));

// --- AI-агент (diff-режим) ---
// Доступен и гостю (демо-режим) — уровень определяет chatTierGate:
//   гость — 3 запроса/день · зарегистрирован без подписки — 5/день ·
//   платный тариф — без счётчика запросов, но денежная квота в месяц
//   (enforceTokenQuota) поверх обычного pay-per-action биллинга.
// quote — бесплатная смета, НЕ считается в дневной лимит (не дёргает модель).
// L12-FIX.5: rate-limit по IP — аноним может дёргать /quote без остановки
// (смета хоть и бесплатная, но это лишняя нагрузка на web + шум в логах).
api.post("/agent/compress", requireAuth, ah(agentC.compress));
api.post("/agent/quote", rateLimit({ windowSec: 60, max: 30 }), ah(agentC.quote));

// --- Пользовательские настройки чата (модель/температура/тон/диалог) ---
// Чтение доступно любому авторизованному; изменение — только ему (requireAuth).
api.get("/agent/settings", requireAuth, ah(agentSettingsC.getSettings));
api.put("/agent/settings", requireAuth, ah(agentSettingsC.putSettings));
api.post(
  "/agent/run",
  chatTierGate,
  requireBalanceIfPaid,
  enforceTokenQuota,
  rateLimit({ windowSec: 60, max: 20 }),
  validate(agentC.runSchema),
  ah(agentC.run)
);
// Потоковая версия (SSE) — тот же контракт, но валидация схемы отдельно
// (тело не JSON-content-type проверяется так же, а стрим-ответу нужен
// ранний заголовок text/event-stream).
api.post(
  "/agent/run/stream",
  chatTierGate,
  requireBalanceIfPaid,
  enforceTokenQuota,
  rateLimit({ windowSec: 60, max: 20 }),
  validate(agentC.runSchema),
  ah(agentC.runStream)
);

// --- История задач ИИ-агента (личный кабинет: «что я уже сделал» + повтор) ---
// Список своих задач и задача по id — только свои (requireAuth + userId в where).
api.post("/track-error/:projectId", ah(errorC.reportError));
api.get("/agent/stats", requireAuth, ah(agentStatsC.getStats));
api.get("/agent/tasks", requireAuth, ah(agentC.listTasks));
api.get("/agent/tasks/:id", requireAuth, ah(agentC.getTask));

// --- Шаблоны типовых задач (стартовые кнопки в чате) ---
// Публичный эндпоинт: шаблоны — это просто текст-подсказки, доступны и гостю.
api.get("/agent/templates", ah(agentC.listTemplates));

// --- SEO ---
api.post(
  "/seo/quick-check",
  rateLimit({ windowSec: 3600, max: 30 }),
  validate(seoC.quickCheckSchema),
  ah(seoC.quickCheck)
);
api.post("/seo/audit", requireAuth, enforceQuota(), validate(seoC.auditSchema), ah(seoC.enqueueAudit));
api.post("/seo/meta", requireAuth, requireBalance(0.01), validate(seoC.metaSchema), ah(seoC.generateMeta));

// --- API-ключи для интеграций (ТЗ п.5) ---
// Создаются/отзываются в личном кабинете (requireAuth), используются как
// Bearer-ключи в публичных эндпоинтах ниже (/api/integrations/*).
api.post("/integrations/keys", requireAuth, validate(apiKeyC.createKeySchema), ah(apiKeyC.createKey));
api.get("/integrations/keys", requireAuth, ah(apiKeyC.listKeys));
api.post("/integrations/keys/:id/revoke", requireAuth, ah(apiKeyC.revokeKey));

// --- Публичный API для интеграций (Bearer-ключ вместо куки/CSRF) ---
// requireApiKey прикрепляет req.user по хэшу ключа. Rate-limit — по IP.
api.post("/integrations/audit", rateLimit({ windowSec: 3600, max: 60 }), integC.requireApiKey, validate(integC.auditSchema), ah(integC.audit));
api.post("/integrations/deploy", rateLimit({ windowSec: 3600, max: 60 }), integC.requireApiKey, validate(integC.deploySchema), ah(integC.deploy));
api.post("/integrations/fix", rateLimit({ windowSec: 3600, max: 120 }), integC.requireApiKey, validate(integC.fixSchema), ah(integC.fix));
api.get("/integrations/status/:queue/:id", integC.requireApiKey, ah(integC.taskStatus));
api.get("/tasks/:queue/:id", requireAuth, ah(seoC.taskStatus));
// История отчётов аудита + экспорт в PDF (только свои записи — проверка владения в контроллере).
api.get("/seo/reports", requireAuth, ah(seoC.listReports));
api.get("/seo/reports/:id/pdf", requireAuth, ah(seoC.reportPdf));

// --- Learn (публичный каталог + практика) ---
api.get("/learn/courses", ah(learnC.listCourses));
api.get("/learn/courses/:courseSlug/lessons/:lessonSlug", ah(learnC.lessonDetail));
api.post(
  "/learn/check",
  rateLimit({ windowSec: 60, max: 40 }),
  validate(learnC.checkSchema),
  ah(learnC.checkLesson)
);
api.post(
  "/learn/mentor",
  rateLimit({ windowSec: 3600, max: 40 }),
  validate(learnC.mentorSchema),
  ah(learnC.askMentor)
);
api.get("/learn/progress", requireAuth, ah(learnC.myProgress));
api.get("/learn/profile", requireAuth, ah(learnC.myProfile));

// --- Заявки с лендинга услуг (публично, без входа) ---
api.post("/leads", rateLimit({ windowSec: 3600, max: 5 }), validate(leadC.leadSchema), ah(leadC.create));

// --- Отзывы (публично: отправка + список одобренных) ---
api.post("/reviews", rateLimit({ windowSec: 3600, max: 5 }), validate(reviewC.createSchema), ah(reviewC.create));
api.get("/reviews", ah(reviewC.listApproved));

// --- Личная история расходов (свои TokenLog) ---
api.get("/reports/me", requireAuth, ah(reportC.myUsage));
// --- Прогресс воронки для кабинета (расходы за месяц, остаток баланса) ---
api.get("/reports/progress", requireAuth, ah(reportC.myProgress));

// --- Подписка (статус для кабинета клиента) ---
api.get("/subscription/me", requireAuth, ah(subC.myStatus));

// --- Оплата Robokassa ---
api.get("/payments/status", ah(paymentC.paymentStatus));
api.post(
  "/payments/checkout",
  requireAuth,
  rateLimit({ windowSec: 60, max: 15 }),
  validate(paymentC.createSchema),
  ah(paymentC.createCheckout)
);

// --- ИИ-техподдержка (доступно и гостю, жёсткий rate-limit — тратит реальные токены) ---
api.post("/support/ask", rateLimit({ windowSec: 3600, max: 15 }), validate(supportC.askSchema), ah(supportC.ask));

// --- FAQ (публично, без входа — для страницы /neobrain/faq и подсказок на других страницах) ---
api.get("/faq", ah(supportC.listFaqPublic));

// --- Аналитика витрины демо-сайтов (Block C.2) ---
// GET /api/track — публичный пиксель 1x1 (CSRF для GET не нужен, см.
// middleware/security.js). Шлём с демо-сайта и со страницы /neobrain/examples.
// Rate-limit по IP защищает от накрутки счётчиков.
api.get("/track", rateLimit({ windowSec: 60, max: 120 }), ah(showcaseC.track));
// GET /api/track/stats — текущие показатели (для владельца, нужен вход).
api.get("/track/stats", requireAuth, ah(showcaseC.stats));

// --- GitHub (ядро: чат → GitHub → деплой сайта) ---
// Публичный OAuth-колбэк — GitHub редиректит сюда после авторизации
// (без входа; state в Redis сопоставляет ответ с нашим пользователем).
api.get("/github/callback", ah(githubC.callback));
api.get("/github/status", requireAuth, ah(githubC.status));
api.get("/github/auth-url", requireAuth, ah(githubC.authUrl));
api.post("/github/token", requireAuth, rateLimit({ windowSec: 3600, max: 20 }), ah(githubC.saveToken));
api.post("/github/disconnect", requireAuth, ah(githubC.disconnect));
api.get("/github/repos", requireAuth, ah(githubC.repos));
api.post("/github/repos", requireAuth, rateLimit({ windowSec: 60, max: 30 }), ah(githubC.createRepo));
api.get("/github/repos/:owner/:repo/branches", requireAuth, ah(githubC.branches));
// «Запушить и развернуть»: файлы проекта → GitHub → деплой (как и другие
// деплои — под оплачиваемой квотой enforceQuota, чтобы не дарить бесплатно).
api.post("/github/push", requireAuth, enforceQuota(), ah(githubC.pushProject));

// --- Вход через VK ID (OAuth 2.1, authorize выполняет виджет SDK на фронте) ---
// Пользователь ЕЩЁ НЕ авторизован → без requireAuth (в отличие от
// /github/auth-url, где привязываем уже вошедшего). Единственный маршрут —
// обмен кода на токен через сервер: виджет SDK присылает
// code+device_id+state+code_verifier → сервер с секретом делает POST
// id.vk.com/oauth2/auth и ставит сессию. POST → под csrfCheck (см. api.use).
api.post("/vk/token", rateLimit({ windowSec: 60, max: 20 }), ah(vkC.token));
// Клиентский вход мини-приложения: launch params пришли с клиента (vk-bridge)
// во фрагменте URL, а не в query. Подпись MD5 проверяется на сервере, поэтому
// подделать вход нельзя. rate-limit — против перебора/нагрузки.
api.post("/vk/mini-login", rateLimit({ windowSec: 60, max: 20 }), ah(vkAppC.miniLogin));

// --- Вход через Яндекс ID (OAuth 2.0) ---
// Та же схема, что у VK: публичная ссылка для страницы входа (пользователь
// ЕЩЁ НЕ авторизован, поэтому без requireAuth) + публичный колбэк, куда
// Яндекс редиректит браузер. Оба маршрута GET → csrfCheck их пропускает.
api.get("/yandex/auth-url", ah(yandexC.authUrl));
api.get("/yandex/callback", ah(yandexC.callback));
// Приём access_token от виджета YaAuthSuggest (implicit token flow). ВАЖНО:
// Яндекс снял YaAuthSuggest с поддержки (SDK отдаёт 404), поэтому кнопка входа
// использует authorization code flow выше, а этот маршрут оставлен как легаси.
// Под CSRF-проверкой (api.use выше) и rate-limit против перебора/флуда.
api.post(
  "/yandex/token",
  rateLimit({ windowSec: 60, max: 10 }),
  ah(yandexC.tokenLogin)
);

// --- Игры 5MB2: лидерборды (Фаза D2 плана усиления) -------------------------
// Публичная таблица рекордов для pixel-quest / ocean-2048. GET — читают все
// (JS игр грузит топ при старте), POST — под CSRF-проверкой (api.use выше)
// и rate-limit по IP/пользователю против флуда ботами.
api.get("/games/leaderboard/:gameSlug", ah(leaderboardC.top));
api.post(
  "/games/leaderboard/:gameSlug",
  rateLimit({ windowSec: 60, max: 20 }),
  ah(leaderboardC.submit)
);

module.exports = { pages: router, api };
