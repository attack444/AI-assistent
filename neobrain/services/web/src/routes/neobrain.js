// =============================================================================
//  Роуты SaaS neobrain: страницы (SSR через EJS) + REST API.
//  Страницы:  /neobrain, /neobrain/plans, /neobrain/login, /neobrain/cabinet,
//             /neobrain/projects, /neobrain/chat, /neobrain/seo, /neobrain/reports
//  API:       /api/auth/*, /api/projects, /api/agent/*, /api/seo/*
// =============================================================================
const express = require("express");
const router = express.Router();

// res.locals.site — доступен во всех инклюдах (см. games.js для контекста).
router.use((req, res, next) => {
  res.locals.site = "neobrain";
  next();
});

const authC = require("../controllers/authController");
const agentC = require("../controllers/agentController");
const seoC = require("../controllers/seoController");
const projC = require("../controllers/projectController");
const learnC = require("../controllers/learnController");
const leadC = require("../controllers/leadController");
const reviewC = require("../controllers/reviewController");
const subC = require("../controllers/subscriptionController");
const supportC = require("../controllers/supportController");
const reportC = require("../controllers/reportController");
const projFilesC = require("../controllers/projectFilesController");
const paymentC = require("../controllers/paymentController");

const { requireAuth } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { csrfCheck } = require("../middleware/security");
const { rateLimit, enforceQuota, requireBalance } = require("../middleware/quota");
const { chatTierGate, enforceTokenQuota } = require("../middleware/chatQuota");
const ah = require("../utils/asyncHandler");

// Баланс проверяем ТОЛЬКО у платных подписчиков — гость и бесплатный
// аккаунт используют принудительно бесплатную модель (chatQuota.js), для
// них требовать пополненный баланс было бы противоречием самой идее
// "N бесплатных запросов в день".
function requireBalanceIfPaid(req, res, next) {
  if (req.chatTier !== "paid") return next();
  return requireBalance(0.01)(req, res, next);
}

// --- Публичные страницы -----------------------------------------------------
router.get("/", (req, res) => res.render("neobrain/home", {
  title: "NeoBrain — AI для деплоя и SEO",
  description: "NeoBrain: деплой сайтов, бесплатные SEO-инструменты, ИИ-агент и обучение. Экосистема 5MB2 — игры на 5mb2.ru, SaaS на neobrain.site.",
  user: req.user,
}));
router.get("/plans", (req, res) => res.render("neobrain/plans", {
  title: "Тарифы NeoBrain",
  description: "Тарифы NeoBrain: Free, Starter, Pro. Оплата за действие, без подписки «на всякий случай».",
  user: req.user,
}));
router.get("/uslugi", (req, res) => res.render("neobrain/uslugi", {
  title: "SEO-продвижение под ключ — NeoBrain",
  description: "SEO-аудит, продвижение и Local SEO для бизнеса от NeoBrain. Фикс-цены от 29 000 ₽, отчёт по итогам работы.",
  user: req.user,
}));
// Один общий аккаунт на оба продукта — но кнопка «Вход» на 5mb2.ru раньше
// вела на эту же страницу с брендингом NeoBrain (светлая тема, чужой логотип)
// поверх тёмно-зелёной игровой темы, что выглядело как переход на другой
// сайт. ?from=games сохраняет визуальный контекст, откуда пришёл пользователь.
router.get("/login", (req, res) => {
  const fromGames = req.query.from === "games";
  res.render("neobrain/login", {
    title: fromGames ? "Вход — 5MB2 GAMES" : "Вход в NeoBrain",
    site: fromGames ? "games" : "neobrain",
    user: req.user,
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

// --- Страницы личного кабинета (нужен вход) ---------------------------------
router.get("/cabinet", requireAuth, (req, res) => res.render("neobrain/cabinet", { title: "Кабинет", user: req.user }));
router.get("/projects", requireAuth, (req, res) => res.render("neobrain/projects", { title: "Проекты", user: req.user }));
// Доступен и гостю — демо-режим 3 запроса/день (см. middleware/chatQuota.js).
// ah() — без него упавший await (напр. БД на секунду недоступна) валил бы
// ВЕСЬ web-процесс для всех пользователей разом, см. комментарий в index.js.
router.get(
  "/chat",
  ah(async (req, res) => {
    const chatPlan = req.user ? await subC.getActivePlan(req.user.id) : null;
    res.render("neobrain/chat", {
      title: "ИИ-агент для правок кода — NeoBrain",
      description: "Опишите задачу словами — ИИ-агент внесёт правку в код в виде diff, прямо в чате. Цена видна заранее, 3 бесплатных запроса в день без регистрации.",
      user: req.user,
      chatPlan,
    });
  })
);
router.get("/seo", requireAuth, (req, res) => res.render("neobrain/seo", { title: "SEO-аудит", user: req.user }));
router.get("/seo-tools", (req, res) =>
  res.render("neobrain/seo-tools", {
    title: "SEO-инструменты онлайн — NeoBrain",
    description:
      "Бесплатные SEO-инструменты: проверка страницы, длина title/description, UTM, Open Graph, ИИ-мета-теги. Или закажите продвижение под ключ.",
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
api.post("/projects", requireAuth, validate(projC.createSchema), ah(projC.create));
api.post("/projects/:id/deploy", requireAuth, enforceQuota(), ah(projC.deploy));
// ZIP-аплоад готового сайта — альтернатива git-репозиторию (см. запрос:
// "до этого была область для загрузки zip"). csrfCheck (см. api.use выше)
// читает только заголовок X-CSRF-Token — с multipart/form-data это работает
// как обычно, фронтенд просто не должен трогать Content-Type сам (его ставит
// браузер с правильным boundary для FormData).
api.post("/projects/:id/deploy-zip", requireAuth, enforceQuota(), ah(projC.deployZip));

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
api.post("/agent/quote", ah(agentC.quote));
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

// --- SEO ---
api.post(
  "/seo/quick-check",
  rateLimit({ windowSec: 3600, max: 30 }),
  validate(seoC.quickCheckSchema),
  ah(seoC.quickCheck)
);
api.post("/seo/audit", requireAuth, enforceQuota(), validate(seoC.auditSchema), ah(seoC.enqueueAudit));
api.post("/seo/meta", requireAuth, requireBalance(0.01), validate(seoC.metaSchema), ah(seoC.generateMeta));
api.get("/tasks/:queue/:id", requireAuth, ah(seoC.taskStatus));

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

module.exports = { pages: router, api };
