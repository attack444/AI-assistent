// =============================================================================
//  ТРЁХУРОВНЕВЫЙ ЛИМИТ ИИ-ЧАТА (/api/agent/run, /api/agent/run/stream):
//
//    1) Гость (не вошёл)                — 3 запроса/день (демо-режим).
//    2) Зарегистрирован, без подписки   — 5 запросов/день.
//    3) Платный тариф (starter/pro)     — без лимита на КОЛИЧЕСТВО запросов,
//       но денежная квота в месяц (эквивалент $10/$30 в токенах модели,
//       см. PLAN_TOKEN_QUOTA_USD) поверх обычного pay-per-action биллинга
//       (requireBalance) — защита от одного клиента, разгоняющего счёт.
//
//  (1) и (2) считаются через express-rate-limit + rate-limit-redis — общий
//  счётчик на все инстансы web (не in-memory), переживает рестарт процесса.
//  При превышении любого из трёх уровней — 429 с предложением сменить тариф.
// =============================================================================
const rateLimit = require("express-rate-limit");
const RedisStore = require("rate-limit-redis").default;
const redis = require("../redis");
const prisma = require("../db");

const DAY_MS = 24 * 60 * 60 * 1000;

// "Динамическая квота" — масштабируется с тарифом (Pro втрое дороже Starter,
// см. PLAN_PRICE_RUB в subscriptionController.js — та же пропорция здесь).

// Гостю и зарегистрированным без подписки — бесплатная модель DeepSeek
// (убрали локальную Ollama; DeepSeek стабильнее и заметно лучше отвечает).
// Демо-доступ не должен тратить деньги: DeepSeek-chat стоит копейки,
// а лимит запросов в сутки ограничен выше (3/5 на день).
const FREE_TIER_MODEL = "deepseek-chat";

function quotaExceededResponse(res, message, extra = {}) {
  return res.status(429).json({
    error: message,
    code: "quota_exceeded",
    upgradeUrl: "/neobrain/plans",
    ...extra,
  });
}

function makeDailyLimiter({ max, prefix, keyGenerator, message }) {
  return rateLimit({
    windowMs: DAY_MS,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    store: new RedisStore({
      sendCommand: (...args) => redis.call(...args),
      prefix: `erl:${prefix}:`,
    }),
    handler: (_req, res) => quotaExceededResponse(res, message, { limit: max, windowDays: 1 }),
  });
}

const guestLimiter = makeDailyLimiter({
  max: 3,
  prefix: "chat-guest",
  keyGenerator: (req) => req.ip,
  message: "Демо-режим: 3 бесплатных запроса к ИИ-чату в день для незарегистрированных. Зарегистрируйтесь, чтобы получить больше.",
});

const freeLimiter = makeDailyLimiter({
  max: 5,
  prefix: "chat-free",
  keyGenerator: (req) => req.user.id,
  message: "Лимит бесплатного аккаунта: 5 запросов к ИИ-чату в день. Оформите платный тариф, чтобы снять ограничение.",
});

// Уровень доступа больше НЕ зависит от тарифа хостинга: платный = есть
// положительный баланс (pay-per-use). Хостинг и ИИ расцеплены.
const paidLimiter = makeDailyLimiter({
  max: 200,
  prefix: "chat-paid",
  keyGenerator: (req) => req.user.id,
  message: "Дневной лимит запросов (200). Продолжите завтра — баланс не сгорает.",
});

async function chatTierGate(req, res, next) {
  if (!req.user) {
    req.chatTier = "guest";
    return guestLimiter(req, res, next);
  }
  const balance = Number(req.user.balanceRub || 0);
  if (balance > 0) {
    req.chatTier = "paid";
    return paidLimiter(req, res, next);
  }
  req.chatTier = "free";
  return freeLimiter(req, res, next);
}

// Денежная квота по тарифу убрана: расход ограничен балансом (requireBalance).
function enforceTokenQuota(req, res, next) {
  return next();
}

// Для guest/free — forceModel в llm.complete()/completeStream(), чтобы
// демо-трафик не бил по платным Claude/DeepSeek. Для paid — undefined
// (обычный выбор модели по taskType, как раньше).
function forceModelForTier(req) {
  return req.chatTier === "paid" ? undefined : FREE_TIER_MODEL;
}

module.exports = { chatTierGate, enforceTokenQuota, forceModelForTier, FREE_TIER_MODEL };
