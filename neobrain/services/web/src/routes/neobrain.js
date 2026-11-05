// =============================================================================
//  Роутер SaaS neobrain: модульная структура (рефакторинг 2026-10-24).
//
//  pages — все SSR-страницы (вынесены в ./neobrain-routes/pages.js).
//  api — REST API, разбит на модули (auth, projects, agent, seo, ...).
//
//  Экспорт: { pages, api } — совместим с app.js (app.use("/", neobrain.pages),
//  app.use("/api", neobrain.api)).
// =============================================================================
const express = require("express");
const pages = require("./neobrain-routes/pages");
const { csrfCheck, ah, errorC, rateLimit } = require("./neobrain-routes/_shared");

// =============================================================================
//  REST API. Всё изменяющее — под CSRF-проверкой и rate-limit.
// =============================================================================
const api = express.Router();
// Виджет-консультант на сайтах клиентов: публичный CORS-эндпоинт, без CSRF.
api.use("/widget", require("./neobrain-routes/api-widget"));
api.use(csrfCheck); // защита от CSRF на всех POST/PUT/DELETE

// --- Модульные роуты (рефакторинг 2026-10-24) ---
// Onboarding: status + celebrate-first-site.
api.use(require("./neobrain-routes/api-onboarding"));
// Auth: email + VK ID + Yandex ID.
api.use(require("./neobrain-routes/api-auth"));
// Командные workspace: участники и роли.
api.use(require("./neobrain-routes/api-workspaces"));
// GitHub OAuth (привязка аккаунта для деплоя).
api.use(require("./neobrain-routes/api-github"));
// Игры 5MB2: лидерборды.
api.use(require("./neobrain-routes/api-games"));
// Проекты (CRUD, деплой, публикация, домен) + файлы проекта (IDE).
api.use(require("./neobrain-routes/api-ide"));
api.use(require("./neobrain-routes/api-projects"));
// AI-агент (compress, quote, run, run/stream, settings, stats, tasks, templates).
api.use(require("./neobrain-routes/api-agent"));
// SEO: quick-check, audit, meta, reports, tasks.
api.use(require("./neobrain-routes/api-seo"));
// Интеграции (API-ключи + публичный API).
api.use(require("./neobrain-routes/api-integrations"));
// Learn (курсы, практика, наставник).
api.use(require("./neobrain-routes/api-learn"));
// Прочее: leads, reviews, reports, subscription, payments, support, faq, track.
api.use(require("./neobrain-routes/api-misc"));
// Поиск по кабинету и уведомления (топбар).
api.use(require("./neobrain-routes/api-ux"));



api.post("/track-error/:projectId", rateLimit({ windowSec: 60, max: 60 }), ah(errorC.reportError));

module.exports = { pages, api };
