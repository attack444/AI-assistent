// =============================================================================
//  Единая точка конфигурации web-сервиса. Всё берём из окружения (.env),
//  чтобы секреты не попадали в код (требование безопасности).
// =============================================================================
const path = require("path");

module.exports = {
  port: Number(process.env.WEB_PORT || 8080),
  nodeEnv: process.env.NODE_ENV || "development",

  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  llmGatewayUrl: process.env.LLM_GATEWAY_URL || "http://127.0.0.1:8090",

  // Корень файлов проектов — та же папка, куда worker клонирует repoUrl при
  // деплое (SITES_ROOT/<projectId>, см. services/worker/src/index.js). IDE
  // читает/пишет файлы здесь через projectFilesController.js.
  sitesRoot: process.env.SITES_ROOT || path.join(__dirname, "..", "data", "sites"),

  // SSO: куки ставим на общий родительский домен, чтобы её видели оба сайта.
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  sessionSecret: process.env.SESSION_SECRET || "dev-insecure-secret",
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
  },

  // Цены разовых товаров (подписки — в subscriptionController.PLAN_PRICE_RUB).
  payments: {
    assetSourcePriceRub: Number(process.env.ASSET_SOURCE_PRICE_RUB || 15000),
    educationAmountsRub: (process.env.EDUCATION_SUPPORT_AMOUNTS_RUB || "100,300,500,1000")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0),
  },
};

module.exports.isRobokassaConfigured = function isRobokassaConfigured() {
  const r = module.exports.robokassa;
  return Boolean(r.merchantLogin && r.password1 && r.password2);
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
