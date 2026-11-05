// =============================================================================
//  Единая точка конфигурации web-сервиса. Всё берём из окружения (.env),
//  чтобы секреты не попадали в код (требование безопасности).
// =============================================================================
const path = require("path");
const { readSecret } = require("./secrets");

module.exports = {
  port: Number(process.env.WEB_PORT || 8080),
  nodeEnv: process.env.NODE_ENV || "development",

  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  llmGatewayUrl: process.env.LLM_GATEWAY_URL || "http://127.0.0.1:8090",
  // Публичный базовый URL для писем/реферальных ссылок. Не берём Host из
  // запроса: иначе Host-header poisoning подменяет ссылку сброса пароля.
  baseUrl: process.env.PUBLIC_URL || process.env.PUBLIC_BASE_URL || "https://neobrain.site",
  // Канонический URL игровой студии (5mb2): Host из запроса для sitemap/robots
  // не используем, иначе Host-header poisoning подменяет ссылки.
  gamesBaseUrl: process.env.PUBLIC_GAMES_URL || "https://5mb2.ru",
  // L11-FIX.2: межсервисный bearer-токен к llm-gateway (тот же GATEWAY_AUTH_TOKEN).
  llmGatewayToken: readSecret("GATEWAY_AUTH_TOKEN") || "",

  // Корень файлов проектов — та же папка, куда worker клонирует repoUrl при
  // деплое (SITES_ROOT/<projectId>, см. services/worker/src/index.js). IDE
  // читает/пишет файлы здесь через projectFilesController.js.
  sitesRoot: process.env.SITES_ROOT || path.join(__dirname, "..", "data", "sites"),

  // SSO: куки ставим на общий родительский домен, чтобы её видели оба сайта.
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  sessionSecret: readSecret("SESSION_SECRET") || "dev-insecure-secret",
  sessionTtlSec: 60 * 60 * 24 * 7, // 7 дней

  // Какой хост — какой сайт. Помогает одному web-контейнеру обслуживать 2 домена.
  hostsGames: (process.env.HOSTS_GAMES || "5mb2.local,5mb2.ru,localhost").split(","),

  // Курс для перевода долларовой квоты ИИ-чата (см. middleware/chatQuota.js)
  // в рубли — тот же курс, что и у llm-gateway при расчёте costRub, чтобы
  // "эквивалент $10" сравнивался с уже накопленным costRub корректно.
  usdRubRate: Number(process.env.USD_RUB_RATE || 95),

  // Юридические реквизиты для оферты/политики конфиденциальности/условий
  // возврата (см. views/neobrain/legal-*.ejs) — ЛЮБОЙ платёжный провайдер
  // (ЮKassa/Robokassa/Prodamus и т.д.) при подключении проверяет, что эти
  // страницы есть на сайте и в них указаны реальные реквизиты продавца.
  // Заполни в .env — без этого страницы всё равно откроются, но с
  // заметной пометкой "заполните реквизиты", а не тихо покажут пустоту.
  legal: {
    fullName: process.env.LEGAL_FULL_NAME || "",
    status: process.env.LEGAL_STATUS || "", // напр. "Самозанятый (налог на профессиональный доход)"
    inn: process.env.LEGAL_INN || "",
    address: process.env.LEGAL_ADDRESS || "",
    email: process.env.LEGAL_EMAIL || process.env.OWNER_EMAIL || "hello@5mb2.ru",
    phone: process.env.LEGAL_PHONE || "",
    // Банковские реквизиты для страницы «Реквизиты» (LEGAL_BANK_* в .env).
    bankName: process.env.LEGAL_BANK_NAME || "",
    bankBik: process.env.LEGAL_BANK_BIK || "",
    bankCorr: process.env.LEGAL_BANK_CORR || "",
    bankAccount: process.env.LEGAL_BANK_ACCOUNT || "",
    // Фиксированная дата публикации юр. документов (оферта, политика, соглашение,
    // правила кредитов, реквизиты). Должна совпадать с датой актуальной редакции.
    publishedAt: process.env.LEGAL_PUBLISHED_AT || "21.10.2026",
  },

  // Robokassa — см. src/robokassa.js и paymentController.js
  robokassa: {
    merchantLogin: process.env.ROBOKASSA_MERCHANT_LOGIN || "",
    password1: process.env.ROBOKASSA_PASSWORD1 || "",
    password2: process.env.ROBOKASSA_PASSWORD2 || "",
    testMode:
      process.env.ROBOKASSA_TEST_MODE === "1" ||
      (process.env.ROBOKASSA_TEST_MODE !== "0" && (process.env.NODE_ENV || "development") !== "production"),
    // Система налогообложения для чека 54-ФЗ: npd (самозанятый), usn_income, osn ...
    sno: process.env.ROBOKASSA_SNO || "npd",
    // ResultURL — уведомления об успешных платежах от Robokassa (обязателен для
    // автоматической активации подписок). По умолчанию https://neobrain.site/api/payments/robokassa/result.
    resultUrl: process.env.ROBOKASSA_RESULT_URL || "https://neobrain.site/api/payments/robokassa/result",
  },

  // Цены разовых товаров (подписки — в subscriptionController.PLAN_PRICE_RUB).
  payments: {
    assetSourcePriceRub: Number(process.env.ASSET_SOURCE_PRICE_RUB || 15000),
    educationAmountsRub: (process.env.EDUCATION_SUPPORT_AMOUNTS_RUB || "100,300,500,1000")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0),
    // Донат-паки для игроков 5mb2 (web-версия, оплата Robokassa).
    // ID совпадают с VK-версией (donate_small/medium/large/mega), но цены
    // в рублях и жемчуг начисляем у нас в БД (GameGrant).
    gameDonatePacks: [
      { id: "donate_small",  title: "Мешочек жемчуга",   priceRub: 50,  pearls: 1000,  icon: "🦪" },
      { id: "donate_medium", title: "Сундук с жемчугом", priceRub: 150, pearls: 3000,  icon: "💰" },
      { id: "donate_large",  title: "Сокровища глубин",  priceRub: 400, pearls: 8000,  icon: "👑" },
      { id: "donate_mega",   title: "Наследие Кракена",  priceRub: 900, pearls: 20000, icon: "🐙" },
    ],
  },

  // GitHub-интеграция (ядро идеи: "в чате сделали сайт — взяли и развернули").
  // OAuth-режим включается заданием GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET
  // (кнопка «Подключить GitHub»). Без них доступен только режим персонального
  // токена (PAT) через POST /api/github/token. Токены храним в Redis
  // (usr:github:{userId}), не в БД и не в куке.
  github: {
    clientId: process.env.GITHUB_CLIENT_ID || "",
    clientSecret: process.env.GITHUB_CLIENT_SECRET || "",
    // Полный URL колбэка OAuth, напр. https://neobrain.site/api/github/callback
    redirectUri: process.env.GITHUB_REDIRECT_URI || "",
  },

  // VK-интеграция: вход через VK (OAuth 2.0), VK Mini Apps, пиксель VK
  // (ретаргетинг Top.Mail.Ru) и ссылки на сообщество 5mb2online.
  // OAuth-режим входа включается заданием VK_APP_ID + VK_CLIENT_SECRET +
  // VK_REDIRECT_URI (кнопка «Войти через VK» на странице входа). Без них
  // кнопка не показывается (graceful degradation, как с GitHub).
  vk: {
    // ID и секрет приложения ВКонтакте (vk.com/apps?act=manage).
    appId: process.env.VK_APP_ID || "",
    clientSecret: process.env.VK_CLIENT_SECRET || "",
    // Полный URL колбэка OAuth, напр. https://neobrain.site/api/vk/callback
    redirectUri: process.env.VK_REDIRECT_URI || "",
    // Секрет Mini Apps (VK_APP_SECRET) — проверка подписи launch params.
    appSecret: process.env.VK_APP_SECRET || "",
    // screen_name сообщества (напр. "5mb2online") — для ссылок «Вступить».
    groupScreenName: process.env.VK_GROUP_SCREEN_NAME || "",
    // Пиксель VK / Top.Mail.Ru (VK_PIXEL_ID) — ретаргетинг на neobrain.site.
    pixelId: process.env.VK_PIXEL_ID || "",
    // Отдельный пиксель для игровой студии 5mb2.ru (VK_PIXEL_GAMES_ID).
    // Раздельные счётчики нужны, чтобы не смешивать аудитории SaaS и игр
    // (см. C3/C4 в 5MB2_ENHANCEMENT_PLAN.md). Если не задан — 5mb2 получает
    // общий pixelId как фолбэк (старое поведение), ретаргетинг не ломается.
    pixelGamesId: process.env.VK_PIXEL_GAMES_ID || "",
  },

  // VK-платежи игры «Океан 2048» (покупка жемчужин за голоса VK).
  // См. controllers/vkPaymentsController.js. Уведомления VK шлёт на
  // /api/payments/vk/notify (роут в app.js). Начисление — в VK Storage
  // пользователя (ключ ocean2048_grants) через secure API.
  vkPayments: {
    // Секретный ключ приложения для платежей (кабинет VK → Платежи).
    secret: process.env.VK_PAYMENTS_SECRET || "",
    // Сервисный ключ доступа приложения — для secure API storage.get/set по user_id.
    serviceAccessKey: process.env.VK_SERVICE_ACCESS_KEY || "",
    apiVersion: process.env.VK_API_VERSION || "5.199",
    // ТОЛЬКО для первичной калибровки/отладки: не проверять подпись уведомлений.
    // В проде выключить (не задавать = 0).
    skipSignature: process.env.VK_PAYMENTS_SKIP_SIGNATURE === "1",
  },

  // Yandex ID: вход через Яндекс (OAuth 2.0).
  // Вход включается заданием YANDEX_CLIENT_ID + YANDEX_CLIENT_SECRET +
  // YANDEX_REDIRECT_URI (кнопка «Войти через Яндекс» на странице входа).
  // Без них кнопка не показывается (graceful degradation, как с VK/GitHub).
  // У Яндекса в /info НЕТ подтверждения email, поэтому вход привязывается по
  // yandexId (уникальная колонка + миграция yandex_oauth, как vkId у VK).
  yandex: {
    // ID и секрет OAuth-приложения из https://oauth.yandex.ru/new (Яндекс ID).
    clientId: process.env.YANDEX_CLIENT_ID || "",
    clientSecret: process.env.YANDEX_CLIENT_SECRET || "",
    // Полный URL колбэка OAuth, напр. https://neobrain.site/api/yandex/callback
    redirectUri: process.env.YANDEX_REDIRECT_URI || "",
    // Яндекс.Вебмастер: коды верификации доменов (мета-тег yandex-verification).
    // Коды выдаёт webmaster.yandex.ru при добавлении сайта. Раздельные:
    // verifyNeobrain — neobrain.site, verifyGames — 5mb2.ru. Пусто у сайта →
    // мета-тег не рендерится (graceful degradation, как с Метрикой).
    verifyNeobrain: process.env.YANDEX_VERIFY_NEOBRAIN || "",
    // Исторический код 5mb2.ru захардкожен в фолбэк, чтобы верификация игрового
    // домена не сломалась, даже если кто-то уберёт переменную из .env.
    verifyGames: process.env.YANDEX_VERIFY_GAMES || "30ae2c77f32bcc83",
    // Яндекс.Метрика: ID счётчиков (числа). Пусто → аналитика не рендерится
    // (graceful degradation, как с VK Pixel). Сниппет в head.ejs грузится
    // только после согласия на cookies (nb_consent_v1=accepted).
    // Раздельные счётчики: metrikaId — neobrain.site, metrikaGamesId — 5mb2.ru.
    metrikaId: process.env.YANDEX_METRIKA_ID || "",
    metrikaGamesId: process.env.YANDEX_METRIKA_GAMES_ID || "",
  },
  // Google Search Console: коды верификации доменов (мета-тег
  // google-site-verification). Коды выдаёт search.google.com/search-console при
  // добавлении сайта (метод «HTML-тег»). Раздельные: verifyNeobrain —
  // neobrain.site, verifyGames — 5mb2.ru. Пусто у сайта → мета-тег не
  // рендерится (graceful degradation, как с Яндекс.Вебмастером).
  google: {
    verifyNeobrain: process.env.GOOGLE_VERIFY_NEOBRAIN || "",
    verifyGames: process.env.GOOGLE_VERIFY_GAMES || "",
  },
};

module.exports.isRobokassaConfigured = function isRobokassaConfigured() {
  const r = module.exports.robokassa;
  return Boolean(r.merchantLogin && r.password1 && r.password2);
};

module.exports.isVkPaymentsConfigured = function isVkPaymentsConfigured() {
  const v = module.exports.vkPayments;
  return Boolean(v.secret && v.serviceAccessKey);
};

// -----------------------------------------------------------------------------
//  Страховка безопасности: в проде НЕЛЬЗЯ стартовать с дефолтным/слабым
//  секретом сессии (иначе куки можно подделать). В dev — только предупреждаем.
//  Вызывается из index.js при старте.
// -----------------------------------------------------------------------------
const WEAK_SECRETS = new Set(["dev-insecure-secret", "change-me-please-32-chars-minimum-secret", ""]);
module.exports.assertSafeConfig = function assertSafeConfig() {
  const s = module.exports.sessionSecret;
  const weak = WEAK_SECRETS.has(s) || s.length < 24;
  if (module.exports.nodeEnv === "production") {
    if (weak) {
      throw new Error(
        "SESSION_SECRET не задан или слишком слабый. В проде задай случайную строку ≥24 символов (например: openssl rand -hex 32)."
      );
    }
    if (!module.exports.databaseUrl) throw new Error("DATABASE_URL обязателен в проде.");
  } else if (weak) {
    console.warn("[web] ВНИМАНИЕ: слабый SESSION_SECRET — ок для dev, но в проде замени на случайный.");
  }
};
