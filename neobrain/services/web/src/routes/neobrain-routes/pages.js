// =============================================================================
//  Страницы SaaS neobrain (SSR через EJS) — все pages.get + pages.use.
//  Вынесено из neobrain.js (рефакторинг 2026-10-24).
// =============================================================================
const express = require("express");
const prisma = require("../../db");
const workspaceAccess = require("../../utils/workspaceAccess");
const helpCenter = require("../../helpArticles");
const pages = express.Router();

// res.locals.site — доступен во всех инклюдах (см. games.js для контекста).
pages.use((req, res, next) => {
  res.locals.site = "neobrain";
  next();
});

// Служебные страницы (вход, личный кабинет, отчёты) не должны попадать в
// индекс поисковиков — это приватная зона. head.ejs читает res.locals.noindex
// и отдаёт <meta name="robots" content="noindex, nofollow">.
pages.use((req, res, next) => {
  const priv = ["/login", "/forgot-password", "/reset-password", "/cabinet", "/projects", "/reports", "/seo", "/integrations", "/dashboard", "/onboarding", "/s"];
  if (priv.some((p) => req.path === p || req.path.startsWith(p + "/"))) {
    res.locals.noindex = true;
  }
  next();
});

const authC = require("../../controllers/authController");
const agentC = require("../../controllers/agentController");
const agentStatsC = require("../../controllers/agentStatsController");
const errorC = require("../../controllers/errorController");
const seoC = require("../../controllers/seoController");
const projC = require("../../controllers/projectController");
const learnC = require("../../controllers/learnController");
const leadC = require("../../controllers/leadController");
const reviewC = require("../../controllers/reviewController");
const subC = require("../../controllers/subscriptionController");
const supportC = require("../../controllers/supportController");
const reportC = require("../../controllers/reportController");
const projFilesC = require("../../controllers/projectFilesController");
const paymentC = require("../../controllers/paymentController");
const agentSettingsC = require("../../controllers/agentSettingsController");
const llmSettings = require("../../llmSettings");
const llm = require("../../llm");
const githubC = require("../../controllers/githubController");
const siteGenC = require("../../controllers/siteGeneratorController");
const showcaseC = require("../../controllers/showcaseController");
const leaderboardC = require("../../controllers/leaderboardController");
const vkC = require("../../controllers/vkOauthController");
const vkAppC = require("../../controllers/vkAppController");
const yandexC = require("../../controllers/yandexOauthController");
const referral = require("../../utils/referral");
const apiKeyC = require("../../controllers/apiKeyController");
const integC = require("../../controllers/integrationController");

const { requireAuth } = require("../../middleware/auth");
const { validate } = require("../../middleware/validate");
const { csrfCheck } = require("../../middleware/security");
const { rateLimit, enforceQuota, requireBalance } = require("../../middleware/quota");
const { chatTierGate, enforceTokenQuota } = require("../../middleware/chatQuota");
const ah = require("../../utils/asyncHandler");
const blogPosts = require("../../blogPosts");
const agentRoles = require("../../agentRoles");
const projectTemplates = require("../../projectTemplates");

// Единый контекст app-shell: счётчики в сайдбаре не зависят от того, что
// именно передал конкретный page-route. Один раз на страницу считаем полные
// количества по БД, а не длину ограниченной выборки.
pages.use(ah(async (req, res, next) => {
  if (!req.user) {
    res.locals.projectCount = 0;
    res.locals.agentCount = 0;
    return next();
  }
  const [projectCount, agentCount] = await Promise.all([
    prisma.project.count({ where: await workspaceAccess.projectWhere(req.user.id) }).catch(() => 0),
    prisma.agentTask.count({ where: { OR: [{ userId: req.user.id }, { billingUserId: req.user.id }] } }).catch(() => 0),
  ]);
  res.locals.projectCount = projectCount;
  res.locals.agentCount = agentCount;
  next();
}));

async function usageChartFor(userId) {
  const days = [];
  const labels = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push({ key, label: d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }), cost: 0 });
    labels.push(d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }));
  }
  const byKey = new Map(days.map((d) => [d.key, d]));
  const logs = await prisma.tokenLog.findMany({
    where: { userId, createdAt: { gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } },
    select: { createdAt: true, costRub: true },
  }).catch(() => []);
  for (const l of logs) {
    const key = new Date(l.createdAt).toISOString().slice(0, 10);
    const day = byKey.get(key);
    if (day) day.cost += Number(l.costRub || 0);
  }
  const roleRows = await prisma.agentTask.groupBy({
    by: ["agentRole"],
    where: { userId, costRub: { gt: 0 } },
    _sum: { costRub: true },
  }).catch(() => []);
  const roleLabels = { frontend: "Frontend", python: "Python", reviewer: "Ревьюер", qa: "QA", debugger: "Отладка", seo: "SEO", developer: "Разработчик" };
  return {
    days: labels,
    costs: days.map((d) => Math.round(d.cost * 100) / 100),
    roles: roleRows.map((r) => roleLabels[r.agentRole] || r.agentRole).filter(Boolean),
    roleCosts: roleRows.map((r) => Math.round(Number(r._sum.costRub || 0) * 100) / 100),
  };
}
const { getApprovedReviews } = require("../../utils/reviewsHelper");
const { reviewSchema } = require("../../utils/schema");

// Баланс проверяем ТОЛЬКО у платных подписчиков — гость и бесплатный
// аккаунт используют принудительно бесплатную модель (chatQuota.js), для
// них требовать пополненный баланс было бы противоречием самой идее
// "N бесплатных запросов в день".
function requireBalanceIfPaid(req, res, next) {
  if (req.chatTier !== "paid") return next();
  return requireBalance(0.01)(req, res, next);
}

// Тариф хостинга для всех страниц кабинета: показываем баннер об окончании.
// Ошибка БД не должна ломать страницу — просто не показываем баннер.
pages.use(async (req, res, next) => {
  if (!req.user) return next();
  try {
    const sub = await prisma.subscription.findUnique({ where: { userId: req.user.id } });
    if (sub && sub.status === "active" && sub.expiresAt) {
      const days = Math.ceil((new Date(sub.expiresAt).getTime() - Date.now()) / 86400000);
      res.locals.hostingPlan = sub.plan;
      res.locals.hostingDaysLeft = days;
      res.locals.hostingExpiring = days <= 7;
    }
  } catch (e) { /* без баннера */ }
  next();
});

// --- Публичные страницы -----------------------------------------------------
// Главная — SEO-требования по ТЗ (часть 1, стр. 1): title с целевым запросом
// «ии-агент для правок сайта» + «деплой» + «seo-аудит бесплатно».
// Splash (новый UX, 2026-10-24):
//   - гость → splash.ejs (лого, анимация, вход/регистрация)
//   - залогиненный → редирект на /neobrain (лендинг)
pages.get("/", ah(async (req, res) => {
  // Главная — лендинг продукта (2026-10-27): гость сразу понимает, что это за
  // инструмент, а вход/регистрация живут на /neobrain/login.
  // /neobrain — старый адрес лендинга: 301 на /, чтобы не плодить дубль.
  if (req.baseUrl === "/neobrain") return res.redirect(301, "/");
  if (req.user) return res.redirect(302, "/neobrain/dashboard");
  const reviews = await getApprovedReviews("uslugi", 10);
  const reviewSchemaObj = reviewSchema({
    reviews,
    itemName: "NeoBrain — ИИ-агент для кода, diff и SEO-аудит",
    itemUrl: "https://neobrain.site/",
  });
  return res.render("neobrain/home", {
    title: "ИИ-агент для кода — diff, версии и ZIP | NeoBrain",
    description: "Опишите задачу по-русски: агент изменит файлы, покажет diff, а вы примете правки и скачаете ZIP. 3 бесплатные попытки после регистрации, без абонемента.",
    user: req.user,
    reviews,
    reviewSchemaJson: reviewSchemaObj ? JSON.stringify(reviewSchemaObj).replace(/</g, "\\u003c") : null,
  });
}));
// Лендинг «ИИ-агент для правок сайта» — публичный, для SEO-трафика из поиска.
// Гость попадает на splash; на /neobrain/ai-agent — расширенный лендинг (home.ejs).
pages.get("/ai-agent", (req, res) => {
  res.redirect(301, "/");
});
// Страница 2 по ТЗ — конверсионный лендинг ИИ-агента под семантику
// «ии для правок сайта», «ии-агент для сайта», «нейросеть для правок кода».
// Авторизованному пользователю по этому же адресу отдаём рабочий экран
// «Диалог с ИИ-агентом» (Figma); гостю — публичный лендинг.
pages.get("/agent", ah(async (req, res) => {
  if (!req.user) {
    return res.render("neobrain/agent", {
      title: "ИИ-агент для правок сайта — правки кода за минуты | NeoBrain",
      description: "Опишите задачу по-русски — ИИ-агент внесёт правку в файлы, покажет diff. 3 бесплатные попытки после входа; цена известна до старта.",
      user: req.user,
    });
  }
  const [projects, settings, modelsStatus] = await Promise.all([
    prisma.project.findMany({ where: await workspaceAccess.projectWhere(req.user.id), orderBy: { createdAt: "desc" }, select: { id: true, name: true } }),
    agentSettingsC.getUserSettings(req.user.id).catch(() => null),
    // Реальный статус моделей: gateway проверяет ключи, health, баланс
    // DeepInfra и отдаёт каталог DeepInfra (tools-модели) с описанием/ценой.
    llm.getModelsStatus().catch(() => null),
  ]);
  const modelOptions = {};
  for (const m of modelsStatus || []) {
    modelOptions[m.id] = llmSettings.AVAILABLE_MODELS[m.id] || m.label || m.id;
  }
  res.render("neobrain/agent-dialog", {
    title: "Диалог с ИИ-агентом",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/agents",
    projects,
    availableModels: Object.keys(modelOptions).length ? modelOptions : llmSettings.AVAILABLE_MODELS,
    modelsStatus,
    settings,
    agentRoles: agentRoles.list(),
    selectedRole: agentRoles.resolveSlug(String(req.query.role || "developer")),
  });
}));
// Страница деплоя удалена из продукта (хостинг снят): старые ссылки ведём в IDE.
pages.get("/deploy", (req, res) => res.redirect(302, "/neobrain/chat"));
// Страница 8 по ТЗ — блог NeoBrain под целевые запросы («как сделать сайт без
// программиста», «деплой из github», «бесплатный seo-аудит», «capacitor»).
pages.get("/blog", (req, res) => {
  const posts = blogPosts.allPosts();
  res.render("neobrain/blog", {
    title: "Блог NeoBrain — ИИ-агент, код и SEO",
    description: "Статьи о работе с ИИ-агентом, diff и версиях, SEO-аудите и обучении программированию от NeoBrain.",
    user: req.user,
    posts,
  });
});
pages.get("/blog/:slug", (req, res) => {
  const post = blogPosts.postBySlug(req.params.slug);
  // 404-вьюха для хоста neobrain — partials/404 (см. app.js isGamesHost-ветку).
  if (!post) return res.status(404).render("partials/404", { title: "Статья не найдена", user: req.user });
  const plain = (post.body || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const fullTitle = `${post.title} — блог NeoBrain`;
  res.render("neobrain/blog-post", {
    title: fullTitle.length > 65 ? post.title : fullTitle,
    description: (post.description || plain).slice(0, 160),
    user: req.user,
    post,
    noindex: !!post.historical,
  });
});
pages.get("/plans", ah(async (req, res) => {
  // Реальная средняя стоимость задачи: TokenLog за 30 дней (costRub уже
  // включает наценку 1.5 из llm-gateway). Никаких «средних по рынку».
  // Считаем медиану (устойчива к выбросам) и показываем её только при
  // достаточной выборке. Иначе — формула, без «средних с потолка».
  let avgTaskCostRub = 0;
  let avgTasksCount = 0;
  let statsReliable = false;
  try {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const rows = await prisma.tokenLog.findMany({
      where: { createdAt: { gte: since }, costRub: { gt: 0 } },
      select: { costRub: true },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    avgTasksCount = rows.length;
    if (rows.length >= 100) {
      const sorted = rows.map((r) => Number(r.costRub)).filter((n) => n > 0).sort((a, b) => a - b);
      if (sorted.length) {
        const mid = Math.floor(sorted.length / 2);
        avgTaskCostRub = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        statsReliable = true;
      }
    }
  } catch (e) { /* без статистики — только формула */ }

  res.render("neobrain/plans", {
    title: "Тарифы NeoBrain — оплата токенов по факту",
    description: "Оплата токенов агента по факту (×1.5), без хостинга и обязательных подписок. 3 бесплатные попытки после регистрации.",
    user: req.user,
    avgTaskCostRub,
    avgTasksCount,
    statsReliable,
  });
}));
// SEO-кабинет: список сайтов и карточка сайта.
pages.get("/seo/sites", requireAuth, ah(async (req, res) => {
  const sites = await prisma.seoSite.findMany({
    where: { ownerId: req.user.id },
    orderBy: { createdAt: "desc" },
  });
  res.render("neobrain/seo-sites", {
    title: "Мои SEO-сайты — NeoBrain",
    description: "Добавьте сайт, подтвердите владение и получите аналитику SEO.",
    noindex: true,
    user: req.user,
    sites,
  });
}));

pages.get("/seo/orders", requireAuth, ah(async (req, res) => {
  const orders = await prisma.seoOrder.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { site: { select: { name: true, domain: true } } },
  });
  res.render("neobrain/seo-orders", {
    title: "Заказы SEO-услуг — NeoBrain",
    description: "История заказов SEO-услуг и статусы.",
    noindex: true,
    user: req.user,
    orders,
  });
}));

pages.get("/seo/orders/:id", requireAuth, ah(async (req, res) => {
  const order = await prisma.seoOrder.findFirst({
    where: { id: req.params.id, userId: req.user.id },
    include: { site: { select: { id: true, name: true, domain: true, url: true, projectId: true } } },
  });
  if (!order) return res.status(404).render("partials/404", { title: "Заказ не найден", user: req.user });
  let result = null;
  try { result = order.resultJson ? JSON.parse(order.resultJson) : null; } catch (e) {}
  res.render("neobrain/seo-order", {
    title: "Заказ SEO-услуги — NeoBrain",
    description: "Детали заказа SEO-услуги.",
    noindex: true,
    user: req.user,
    order,
    result,
  });
}));

pages.get("/seo/content", requireAuth, ah(async (req, res) => {
  const sites = await prisma.seoSite.findMany({
    where: { ownerId: req.user.id, status: "verified" },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, domain: true, url: true, projectId: true },
  });
  res.render("neobrain/seo-content", {
    title: "Контент под SEO — NeoBrain",
    description: "Сгенерируйте статью под SEO: title, description, структура и HTML.",
    noindex: true,
    user: req.user,
    sites,
  });
}));

pages.get("/seo/site/:id", requireAuth, ah(async (req, res) => {
  const site = await prisma.seoSite.findFirst({ where: { id: req.params.id, ownerId: req.user.id } });
  if (!site) return res.status(404).render("partials/404", { title: "Сайт не найден", user: req.user });
  let audit = null;
  let gsc = null;
  let yandex = null;
  try { audit = site.lastAuditJson ? JSON.parse(site.lastAuditJson) : null; } catch (e) {}
  try { gsc = site.gscJson ? JSON.parse(site.gscJson) : null; } catch (e) {}
  try { yandex = site.yandexJson ? JSON.parse(site.yandexJson) : null; } catch (e) {}
  const connections = await prisma.seoSiteConnection.findMany({
    where: { siteId: site.id },
    select: { provider: true, expiresAt: true, updatedAt: true },
  });
  const audits = await prisma.seoSiteAudit.findMany({
    where: { siteId: site.id },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, score: true, grade: true, countsJson: true, createdAt: true },
  });
  res.render("neobrain/seo-site", {
    title: site.name + " — SEO-аналитика | NeoBrain",
    description: "SEO-аналитика сайта: верификация, аудит, отчёты.",
    noindex: true,
    user: req.user,
    site,
    audit,
    gsc,
    yandex,
    connections,
    audits,
  });
}));

// Публичный кейс: реальный аудит neobrain.site, без выдуманных цифр.
pages.get("/seo-case", ah(async (req, res) => {
  const redis = require("../../redis");
  const { auditPageUrl } = require("../../utils/seoPageAudit");
  let audit = null;
  try {
    const cached = await redis.get("seo-case:neobrain");
    if (cached) audit = JSON.parse(cached);
  } catch (e) {}
  if (!audit) {
    audit = await auditPageUrl("https://neobrain.site/").catch(() => null);
    if (audit) redis.set("seo-case:neobrain", JSON.stringify(audit), "EX", 3600).catch(() => {});
  }
  res.render("neobrain/seo-case", {
    title: "Кейс NeoBrain: SEO-аудит сайта на 100/100",
    description: "Реальный аудит neobrain.site: 100/100, 0 ошибок, 133 страницы с уникальными метатегами. Что исправили и как проверить свой сайт.",
    user: req.user,
    audit,
  });
}));

// Отдельные посадочные страницы под каждую SEO-услугу (поисковый трафик).
const SEO_SERVICE_EXTRA = {
  audit: {
    title: "SEO-аудит сайта с ИИ — аудит и семантика | NeoBrain",
    description: "Автоматический SEO-аудит: индексация, метатеги, скорость, семантика и план правок. Отчёт по любому сайту, оплата с баланса.",
    intro: "Проверяем сайт целиком: что мешает индексации, какие страницы теряют трафик, какие запросы уже приносят клики. На выходе — приоритетный план, а не 100 страниц PDF.",
    bullets: ["Краулинг и ошибки индексации", "Метатеги, H1, canonical, alt", "Скорость и дубли", "Семантика и кластеры", "План правок по приоритетам"],
    faq: [["Сколько занимает аудит?", "Обычно 1–3 минуты для сайта до 100 страниц."], ["Нужен доступ к сайту?", "Нет, для аудита достаточно URL. Доступ нужен только для правок."], ["Что с ценой?", "Смета фиксируется до запуска, оплата с баланса NeoBrain."]],
  },
  content: {
    title: "SEO-контент с ИИ — статьи под запросы | NeoBrain",
    description: "Генерация SEO-статей: структура под интент, title и description, HTML и перелинковка. Цена фиксируется до запуска.",
    intro: "Не «текст ради текста», а страница под конкретный запрос: структура, ответ на интент, метатеги и HTML, который можно сразу опубликовать.",
    bullets: ["Структура под поисковый интент", "Title и description", "HTML статьи", "Schema.org и перелинковка", "Проверка на переспам"],
    more: "Страница под запрос — это не только текст. Мы собираем структуру под интент, проверяем переспам, добавляем метатеги и внутренние ссылки, чтобы статья могла сразу занять место в контенте сайта. Подходит для блога, услуг, категорий и посадочных страниц. Если у вас уже есть текст, его можно переписать под семантику, сохранив смысл и факты.",
    faq: [["Кто пишет текст?", "ИИ по вашему брифу; вы проверяете и публикуете."], ["Можно ли отредактировать?", "Да, HTML скачивается и правится в любом редакторе."], ["Сколько стоит?", "2 700 ₽ за статью, цена известна до запуска."]],
  },
  optimization: {
    title: "SEO-оптимизация страниц с ИИ — diff и файлы | NeoBrain",
    description: "Оптимизация метатегов, структуры и перелинковки. Diff и готовые файлы после подтверждения.",
    intro: "Правим то, что уже есть: title, description, H1, canonical, alt, robots и sitemap. Сначала показываем diff — вы применяете изменения после проверки.",
    bullets: ["Title и description по кластерам", "H1–H3 и структура", "Canonical и alt", "robots.txt и sitemap.xml", "Diff и откат"],
    more: "Оптимизация нужна, когда сайт уже работает, но страницы теряют клики из-за слабых метатегов, дублей, отсутствия canonical или структуры. Мы не переписываем сайт целиком: собираем безопасный пакет правок, показываем diff и отдаём готовые файлы после вашего подтверждения. Для внешних сайтов отдаём готовый отчёт и патчи.",
    faq: [["Что если что-то сломается?", "Живой сайт не меняется до применения; есть diff и возможность отката."], ["Для каких сайтов?", "Для проектов NeoBrain — полный цикл; для внешних — отчёт и патчи."], ["Сколько стоит?", "4 500 ₽, цена фиксируется до запуска."]],
  },
  monitoring: {
    title: "SEO-мониторинг сайта с ИИ — отчёты и аудит | NeoBrain",
    description: "Мониторинг SEO: еженедельный аудит, история оценок, ошибки и отчёт на email. Подключение на 30 дней.",
    intro: "Сайт меняется — и SEO-ошибки возвращаются. Мониторинг проверяет сайт каждую неделю, хранит историю и присылает отчёт, чтобы не пропустить просадку.",
    bullets: ["Еженедельный аудит", "История оценок и ошибок", "Email-отчёт", "Динамика «до/после»", "Продление на 30 дней"],
    more: "Мониторинг полезен, когда сайт уже приносит трафик и нужно вовремя замечать просадки: потерянные метатеги, ошибки индексации, медленные страницы, пропавший sitemap. Каждую неделю мы сохраняем срез и присылаем отчёт на email, чтобы изменения не остались незамеченными. История оценок помогает понять, что реально влияет на сайт.",
    faq: [["Как часто проверяете?", "Раз в неделю, плюс можно запустить вручную."], ["Что в отчёте?", "Оценка, ошибки, предупреждения и что изменилось."], ["Сколько стоит?", "4 500 ₽ за 30 дней, продление — по желанию."]],
  },
};

pages.get("/uslugi/:slug", ah(async (req, res) => {
  const { SERVICES, bySlug } = require("../../seoServices");
  const service = bySlug(req.params.slug);
  if (!service) return res.status(404).render("partials/404", { title: "Услуга не найдена", user: req.user });
  const meta = SEO_SERVICE_EXTRA[service.slug];
  if (!meta) return res.status(404).render("partials/404", { title: "Услуга не найдена", user: req.user });
  res.render("neobrain/uslugi-service", {
    title: meta.title,
    description: meta.description,
    user: req.user,
    service,
    meta,
    services: SERVICES,
    faqJson: JSON.stringify({"@context":"https://schema.org","@type":"FAQPage","mainEntity":meta.faq.map(function(f){return {"@type":"Question","name":f[0],"acceptedAnswer":{"@type":"Answer","text":f[1]}}})}),
  });
}));

pages.get("/uslugi", ah(async (req, res) => {
  const reviews = await getApprovedReviews("uslugi", 10);
  const { SERVICES } = require("../../seoServices");
  const market = await require("../../seoMarket").get().catch(() => null);
  const reviewSchemaObj = reviewSchema({
    reviews,
    itemName: "NeoBrain — SEO с ИИ (автоматический)",
    itemUrl: "https://neobrain.site/neobrain/uslugi",
  });
  res.render("neobrain/uslugi", {
    title: "SEO-услуги с ИИ — аудит, семантика, контент | NeoBrain",
    description: "SEO-услуги для любого сайта: технический аудит, семантика, контент, on-page и мониторинг. ИИ + проверка, оплата с баланса.",
    user: req.user,
    reviews,
    services: SERVICES,
    market,
    reviewSchemaJson: reviewSchemaObj ? JSON.stringify(reviewSchemaObj).replace(/</g, "\\u003c") : null,
  });
}));
// Витрина примеров — живые сайты, созданные ИИ (демо «Кофейня Утро» на utro.neobrain.site).
pages.get("/examples", (req, res) => res.render("neobrain/examples", {
  title: "Примеры сайтов, собранных ИИ — NeoBrain",
  description: "Живые примеры проектов, собранных ИИ на NeoBrain: кофейня «Утро» и другие. Открывайте и создавайте свой.",
  user: req.user,
}));
// Один общий аккаунт на оба продукта — но кнопка «Вход» на 5mb2.ru раньше
// вела на эту же страницу с брендингом NeoBrain (светлая тема, чужой логотип)
// поверх тёмно-зелёной игровой темы, что выглядело как переход на другой
// сайт. ?from=games сохраняет визуальный контекст, откуда пришёл пользователь.
// /login → / (форма теперь на splash). Сохраняем next/ref.
// from=games (старые ссылки с 5mb2) → /games/login (свой шаблон 5mb2).
pages.get("/login", (req, res) => {
  const fromGames = req.query.from === "games";
  if (fromGames) return res.redirect(301, "/games/login");
  if (req.user) return res.redirect(302, "/neobrain/dashboard");
  // Реф-код — в куку, чтобы пережил регистрацию.
  const ref = typeof req.query.ref === "string" ? req.query.ref.trim().toUpperCase().slice(0, 32) : "";
  if (ref) {
    res.cookie("nb_ref", ref, {
      httpOnly: true, sameSite: "lax", secure: req.secure,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
  // Вход и регистрация — отдельная страница (splash-шаблон), а не главная.
  // next сохраняется в query: auth.js читает его после успешного входа.
  res.render("neobrain/splash", {
    title: "Вход в NeoBrain",
    description: "Вход и регистрация в NeoBrain: ИИ-агент для кода, diff, ZIP и SEO.",
    user: null,
    site: "neobrain",
    ref: ref || (req.cookies && req.cookies.nb_ref ? req.cookies.nb_ref : ""),
    vkConfigured: require("../../vk-oauth").oauthConfigured(),
    vkPublic: require("../../vk-oauth").getPublicConfig(),
    yandexConfigured: require("../../yandex-oauth").oauthConfigured(),
    yandexPublic: require("../../yandex-oauth").getPublicConfig(),
  });
});
// Восстановление пароля — раньше отсутствовало полностью.
pages.get("/forgot-password", (req, res) =>
  res.render("neobrain/forgot-password", { title: "Восстановление пароля — NeoBrain", user: req.user })
);
pages.get("/reset-password", (req, res) =>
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
pages.get("/vk-app", ah(vkAppC.page));

// --- Страницы личного кабинета (нужен вход) ---------------------------------
// Кабинет: для старых аккаунтов (созданных до реф-программы) довыдаём реф-код
// и ссылку здесь же — чтобы блок «Приведи друга» был у всех, а не только у
// новых пользователей. ensureReferral обновляет user в БД и возвращает его.
pages.get("/cabinet", requireAuth, (req, res) => {
  res.redirect(301, "/dashboard");
});
// Онбординг больше не отдельный хостинг-мастер: создание проекта живёт в IDE
// (кнопка «+»), сюда ведут старые ссылки — редиректим в IDE с открытой модалкой.
pages.get("/onboarding", requireAuth, (req, res) => res.redirect(302, "/neobrain/ide?new=1"));

// Голый /dashboard → редирект на /s/<последний-проект>/dashboard.
// «Обзор» (глобальный dashboard) — скрин 4. Все проекты и KPI на одном экране.
// /s/<slug>/dashboard — это «Хостинг» для конкретного сайта (скрин 1), другой роут.
pages.get("/dashboard", requireAuth, ah(async (req, res) => {
  const projects = await prisma.project.findMany({
    where: await workspaceAccess.projectWhere(req.user.id),
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const projectCount = Number(res.locals.projectCount || 0);
  const agentCount = Number(res.locals.agentCount || 0);
  const publishedCount = projects.filter(function(p) { return p.published; }).length;

  // Посетители за неделю — сумма по всем проектам (Redis visits.<id>.week)
  let weeklyVisitors = 0;
  try {
    const redis = require("../../redis");
    for (const p of projects) {
      try {
        const v = await redis.hgetall("visits:" + p.id);
        if (v && v.week) weeklyVisitors += Number(v.week) || 0;
      } catch (_) {}
    }
  } catch (_) {}

  // Деплои + свежие события
  const [deployCount, recentDeploys, recentTasks, successfulPayments] = await Promise.all([
    prisma.deployLog.count({ where: { project: { ownerId: req.user.id } } }).catch(function() { return 0; }),
    prisma.deployLog.findMany({
      where: { project: { ownerId: req.user.id } },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { project: { select: { name: true, slug: true } } },
    }).catch(function() { return []; }),
    prisma.agentTask.findMany({
      where: { OR: [{ userId: req.user.id }, { billingUserId: req.user.id }] },
      orderBy: { createdAt: "desc" },
      take: 3,
    }).catch(function() { return []; }),
    prisma.payment.count({
      where: { subscription: { userId: req.user.id }, status: "succeeded" },
    }).catch(function() { return 0; }),
  ]);
  const quickStartSteps = [
    { key: "project", done: projectCount > 0, title: "Создайте первый проект", sub: "С нуля или из шаблона", href: "/neobrain/projects" },
    { key: "agent", done: agentCount > 0, title: "Запустите ИИ-агента", sub: "Выберите роль и опишите задачу", href: "/neobrain/agents" },
    { key: "help", done: !!req.user.helpVisitedAt, title: "Откройте справку или обучение", sub: "Короткие инструкции и курсы", href: "/help" },
  ];
  const quickStartDone = quickStartSteps.filter((s) => s.done).length;
  const hasActivity = projectCount > 0 || agentCount > 0;
  const isTestBalance = Number(req.user.balanceRub || 0) === 100 && successfulPayments === 0;
  const usageChart = await usageChartFor(req.user.id);

  res.render("neobrain/app-overview", {
    title: "Обзор",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    currentPath: "/neobrain/dashboard",
    activeSite: null,
    sites: projects.map(function(p) { return { id: p.id, slug: p.slug, name: p.name, published: p.published }; }),
    projects,
    projectCount,
    agentCount,
    publishedCount,
    weeklyVisitors,
    deployCount,
    recentDeploys,
    recentTasks,
    quickStartSteps,
    quickStartDone,
    hasActivity,
    isTestBalance,
    usageChart,
  });
}));

pages.get("/projects", requireAuth, ah(async (req, res) => {
  const [projects, workspaces] = await Promise.all([
    prisma.project.findMany({
      where: await workspaceAccess.projectWhere(req.user.id),
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, slug: true, published: true },
    }),
    workspaceAccess.listForUser(req.user.id),
  ]);
  res.render("neobrain/projects", {
    title: "Проекты",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: projects,
    workspaces,
    projectTemplates: projectTemplates.list(),
    currentPath: "/neobrain/projects",
  });
}));
// Приглашение в workspace: подтверждение перед вступлением.
pages.get("/workspace/join", requireAuth, (req, res) => {
  res.render("neobrain/workspace-join", {
    title: "Приглашение в команду",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/workspace",
    token: String(req.query.token || ""),
  });
});

// Командные workspace: список, участники, роли (owner/admin/editor/viewer).
pages.get("/workspace", requireAuth, ah(async (req, res) => {
  const workspaces = await workspaceAccess.listForUser(req.user.id);
  const currentId = String(req.query.workspace || workspaces[0]?.id || "");
  let current = workspaces.find((w) => w.id === currentId) || workspaces[0] || null;
  let members = [];
  if (current) {
    const row = await prisma.workspace.findUnique({
      where: { id: current.id },
      include: {
        members: {
          include: { user: { select: { id: true, email: true, displayName: true } } },
          orderBy: { createdAt: "asc" },
        },
        _count: { select: { projects: true } },
      },
    });
    members = row ? row.members.map((m) => ({
      userId: m.userId,
      role: m.role,
      email: m.user.email,
      displayName: m.user.displayName,
    })) : [];
    current = {
      ...current,
      role: await workspaceAccess.roleForWorkspace(current.id, req.user.id),
      projectCount: row?._count?.projects || 0,
    };
  }
  res.render("neobrain/workspace", {
    title: "Командное пространство",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/workspace",
    workspaces,
    current,
    members,
  });
}));

// Профиль (2026-10-25): LLM-модель, реф-программа, безопасность, экспорт данных.
pages.get("/profile", requireAuth, ah(async (req, res) => {
  const [settings, subscription, agentTaskCount, sessionCount, webauthnCount] = await Promise.all([
    agentSettingsC.getUserSettings(req.user.id).catch(() => null),
    prisma.subscription.findUnique({ where: { userId: req.user.id } }).catch(() => null),
    prisma.agentTask.count({ where: { userId: req.user.id } }).catch(() => 0),
    prisma.session.count({ where: { userId: req.user.id, expiresAt: { gt: new Date() } } }).catch(() => 0),
    prisma.webAuthnCredential.count({ where: { userId: req.user.id } }).catch(() => 0),
  ]);
  res.render("neobrain/profile", {
    title: "Личный профиль",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/profile",
    settings,
    availableModels: llmSettings.AVAILABLE_MODELS,
    subscription,
    agentTaskCount,
    sessionCount,
    twoFactorEnabled: !!req.user.twoFactorEnabled,
    recoveryCodesLeft: (req.user.twoFactorRecoveryCodes || []).length,
    hasPassword: !!req.user.passwordHash,
    webauthnCount,
  });
}));

// Баланс и история. Payment + TokenLog — фактические источники истории;
// постраничный вывод и агрегаты считаются по всей истории пользователя.
pages.get("/balance", requireAuth, ah(async (req, res) => {
  const userId = req.user.id;
  const pageSize = 10;
  const requestedPage = Math.max(1, Number(req.query.page) || 1);
  const tab = req.query.tab === "usage" ? "usage" : "operations";
  const [paymentsCount, paymentsAgg, usageCount, usageAgg, usageByType, subscription] = await Promise.all([
    prisma.payment.count({ where: { subscription: { userId } } }).catch(() => 0),
    prisma.payment.aggregate({
      where: { subscription: { userId }, status: "succeeded" },
      _sum: { amountRub: true },
    }).catch(() => ({ _sum: { amountRub: 0 } })),
    prisma.tokenLog.count({ where: { userId } }).catch(() => 0),
    prisma.tokenLog.aggregate({
      where: { userId },
      _sum: { costRub: true },
      _count: { _all: true },
    }).catch(() => ({ _sum: { costRub: 0 }, _count: { _all: 0 } })),
    prisma.tokenLog.groupBy({
      by: ["taskType"],
      where: { userId },
      _sum: { costRub: true },
      _count: { _all: true },
    }).catch(() => []),
    prisma.subscription.findUnique({ where: { userId } }).catch(() => null),
  ]);
  const paymentsPages = Math.max(1, Math.ceil(paymentsCount / pageSize));
  const usagePages = Math.max(1, Math.ceil(usageCount / pageSize));
  const paymentsPage = Math.min(requestedPage, paymentsPages);
  const usagePage = Math.min(requestedPage, usagePages);
  const [payments, tokenLogs] = await Promise.all([
    prisma.payment.findMany({
      where: { subscription: { userId } },
      orderBy: { createdAt: "desc" },
      skip: (paymentsPage - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
    prisma.tokenLog.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: (usagePage - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
  ]);
  const balance = Number(req.user.balanceRub || 0);
  const usageChart = await usageChartFor(userId);
  res.render("neobrain/balance", {
    title: "Баланс",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/balance",
    balance,
    credits: Math.round(balance * 12.4),
    creditsLimit: 5000,
    payments,
    tokenLogs,
    subscription,
    paymentsCount,
    paymentsPages,
    paymentsPage,
    paymentsSum: Number(paymentsAgg?._sum?.amountRub || 0),
    usageCount,
    usagePages,
    usagePage,
    usageSum: Number(usageAgg?._sum?.costRub || 0),
    usageByType: (usageByType || []).map((row) => ({
      taskType: row.taskType || "agent",
      count: row._count?._all || 0,
      sum: Number(row._sum?.costRub || 0),
    })),
    balanceTab: tab,
    balancePage: Math.max(paymentsPage, usagePage),
    usageChart,
  });
}));

// API-ключи и документация публичного API для интеграций (ТЗ п.5).
pages.get("/integrations", requireAuth, (req, res) => res.render("neobrain/integrations", { title: "API для интеграций", user: req.user }));
// Каталог сценариев/ролей ИИ-агента. Пока это точки входа в один и тот же
// агент, но с разными стартовыми задачами; отдельные модели не выдумываем.
pages.get("/agents", requireAuth, ah(async (req, res) => {
  const agentRunCount = await prisma.agentTask.count({ where: { userId: req.user.id } }).catch(() => 0);
  res.render("neobrain/agents", {
    title: "ИИ-агенты",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/agents",
    agentRoles: agentRoles.list(),
    agentRunCount,
  });
}));
// NeoBrain IDE (Figma): рабочий редактор нового интерфейса.
// Старый fullscreen /neobrain/chat ниже оставлен только как redirect.
pages.get("/ide", requireAuth, ah(async (req, res) => {
  const [projects, task, workspaces] = await Promise.all([
    prisma.project.findMany({
      where: await workspaceAccess.projectWhere(req.user.id),
      orderBy: { createdAt: "desc" },
      select: {
        id: true, name: true, slug: true, published: true, deployUrl: true, status: true,
        workspace: { select: { id: true, name: true } },
      },
    }),
    req.query.task
      ? prisma.agentTask.findFirst({
          where: { id: String(req.query.task), OR: [{ userId: req.user.id }, { billingUserId: req.user.id }] },
          select: { id: true, instruction: true, result: true, model: true, mode: true, status: true, projectId: true, costRub: true, agentRole: true, terminalLogs: true },
        }).catch(() => null)
      : null,
    workspaceAccess.listForUser(req.user.id),
  ]);
  const requested = String(req.query.project || "");
  const selectedProject = projects.find((p) => p.id === requested) || projects[0] || null;
  res.set("Cache-Control", "no-store");
  res.render("neobrain/ide", {
    title: "NeoBrain IDE",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    projects,
    workspaces,
    selectedProject,
    selectedProjectId: selectedProject ? selectedProject.id : "",
    balance: Number(req.user.balanceRub || 0),
    task,
    prompt: String(req.query.prompt || "").slice(0, 4000),
    currentPath: "/neobrain/ide",
  });
}));
// Старый IDE выведен из эксплуатации. Все ссылки/закладки ведут на новый
// редактор; query (project/task/prompt) сохраняем, чтобы переходы не теряли
// выбранный проект или созданную задачу.
pages.get("/chat", requireAuth, (req, res) => {
  const qs = new URLSearchParams();
  for (const key of ["project", "task", "prompt", "new"]) {
    if (req.query[key] != null && String(req.query[key]) !== "") qs.set(key, String(req.query[key]));
  }
  res.redirect(302, "/neobrain/ide" + (qs.toString() ? `?${qs.toString()}` : ""));
});
pages.get("/seo", requireAuth, ah(async (req, res) => {
  const seoReportCount = await prisma.seoAuditReport.count({ where: { userId: req.user.id } }).catch(() => 0);
  res.render("neobrain/seo", {
    title: "SEO-инструменты",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: "app",
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/seo",
    seoReportCount,
  });
}));
pages.get("/seo-tools", (req, res) =>
  res.render("neobrain/seo-tools", {
    title: "SEO-аудит сайта бесплатно — 8 проверок онлайн | NeoBrain",
    description:
      "Проверьте сайт по 8 параметрам бесплатно: title, description, H1, Open Graph, UTM, robots, sitemap. Нужны правки в коде — откройте ИИ-агента в IDE.",
    user: req.user,
  })
);
pages.get("/guides/first-apk", (req, res) =>
  res.render("neobrain/guides-first-apk", {
    title: "Видео-гайд: первый APK на телефоне — NeoBrain Learn",
    description:
      "Пошаговый гайд Capacitor: подготовка веба, cap init, Android Studio, Internal testing в Google Play.",
    user: req.user,
  })
);
// Публичная страница вопросов-ответов — доступна без входа, не только из админки.
// Справочный центр: список статей и отдельная статья (публичные, индексируются).
pages.get("/help", (req, res) => {
  if (req.user) {
    prisma.user.update({ where: { id: req.user.id }, data: { helpVisitedAt: new Date() } }).catch(() => {});
  }
  res.render("neobrain/help", {
    title: "Помощь по NeoBrain: проекты, ИИ-агент, SEO и обучение",
    description: "Справочный центр NeoBrain: рабочая папка, задачи ИИ-агенту, модели и стоимость, SEO-аудит, обучение, баланс и безопасность.",
    user: req.user,
    site: "neobrain",
    _site: "neobrain",
    _layout: req.user ? "app" : undefined,
    activeSite: null,
    sites: [],
    currentPath: "/neobrain/help",
    categories: helpCenter.categories(),
    articles: helpCenter.all(),
    helpSections: helpCenter.sections(),
    helpBalance: req.user ? Number(req.user.balanceRub || 0) : null,
  });
});
pages.get("/help/:slug", (req, res, next) => {
  const article = helpCenter.bySlug(req.params.slug);
  if (!article) return next();
  const related = helpCenter.all().filter((a) => a.slug !== article.slug && a.category === article.category).slice(0, 3);
  res.render("neobrain/help-article", {
    title: article.title + " — Помощь NeoBrain",
    description: article.summary,
    user: req.user,
    article,
    related,
  });
});

// Старый адрес настроек: ведём в профиль, чтобы не отдавать 404.
pages.get(["/settings", "/neobrain/settings"], (req, res) => res.redirect(301, "/neobrain/profile"));

pages.get("/faq", ah(supportC.faqPage));

// Юридические страницы — обязательны для подключения ЛЮБОГО платёжного
// провайдера (ЮKassa/Robokassa/Prodamus и т.п. проверяют их при регистрации
// продавца), общие для neobrain.site и 5mb2.ru (один и тот же продавец).
const config = require("../../config");
pages.get("/oferta", (req, res) => res.render("neobrain/legal-oferta", {
  title: "Публичная оферта — NeoBrain", user: req.user, legal: config.legal,
  description: "Условия оказания услуг NeoBrain и 5MB2 GAMES.",
}));
pages.get("/privacy", (req, res) => res.render("neobrain/legal-privacy", {
  title: "Политика конфиденциальности — NeoBrain", user: req.user, legal: config.legal,
  description: "Как обрабатываются персональные данные на NeoBrain и 5MB2 GAMES.",
}));
pages.get("/refund", (req, res) => res.render("neobrain/legal-refund", {
  title: "Условия возврата средств — NeoBrain", user: req.user, legal: config.legal,
  description: "Условия и порядок возврата средств за услуги NeoBrain и 5MB2 GAMES.",
}));
pages.get("/requisites", (req, res) => res.render("neobrain/legal-requisites", {
  title: "Реквизиты продавца — NeoBrain", user: req.user, legal: config.legal, site: "neobrain",
  description: "Реквизиты продавца (самозанятый) NeoBrain и 5MB2 GAMES: ИНН, адрес, банковские реквизиты для выплат.",
}));
// Старые ссылки на «Контакты» — на блок контактов страницы «О сервисе».
pages.get("/contacts", (req, res) => res.redirect(301, "/neobrain/about#contacts"));
// «О сервисе» — отдельная публичная страница. Раньше ссылка в футере «О сервисе»
// вела на главную /neobrain (которая рендерит ту же home.ejs), что не отвечало
// ожиданиям: отдельного описания сервиса не было. Теперь есть своя страница.
pages.get("/about", (req, res) => res.render("neobrain/about", {
  title: "О сервисе NeoBrain — ИИ-агент, SEO, обучение",
  description: "NeoBrain — платформа, где ИИ-агент работает с файлами проекта, плюс SEO-инструменты и обучение разработке. Один аккаунт — все продукты.",
  user: req.user,
}));
pages.get("/payment/success", paymentC.paymentSuccess);
pages.get("/payment/fail", paymentC.paymentFail);
pages.get("/reports", requireAuth, (req, res) => res.render("neobrain/reports", { title: "Отчёты", user: req.user }));
pages.get("/learn", ah(learnC.learnHome));
pages.get("/learn/:slug/:lessonSlug", ah(learnC.lessonPage));
pages.get("/learn/:slug", ah(learnC.coursePage));



module.exports = pages;
