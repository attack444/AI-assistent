// =============================================================================
//  Общие импорты, middleware и хелперы для модулей роутов neobrain.
//  Лежит в routes/neobrain-routes/_shared.js — пути на уровень выше (../../).
// =============================================================================
const express = require("express");
const prisma = require("../../db");

// Controllers
const authC = require("../../controllers/authController");
const webauthnC = require("../../controllers/webauthnController");
const workspaceC = require("../../controllers/workspaceController");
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
const supportChatC = require("../../controllers/supportChatController");
const reportC = require("../../controllers/reportController");
const projFilesC = require("../../controllers/projectFilesController");
const paymentC = require("../../controllers/paymentController");
const agentSettingsC = require("../../controllers/agentSettingsController");
const githubC = require("../../controllers/githubController");
const siteGenC = require("../../controllers/siteGeneratorController");
const showcaseC = require("../../controllers/showcaseController");
const leaderboardC = require("../../controllers/leaderboardController");
const vkC = require("../../controllers/vkOauthController");
const vkAppC = require("../../controllers/vkAppController");
const yandexC = require("../../controllers/yandexOauthController");
const apiKeyC = require("../../controllers/apiKeyController");
const integC = require("../../controllers/integrationController");

// Утилиты и настройки
const llm = require("../../llm");
const llmSettings = require("../../llmSettings");
const referral = require("../../utils/referral");
const blogPosts = require("../../blogPosts");
const { getApprovedReviews } = require("../../utils/reviewsHelper");
const { reviewSchema } = require("../../utils/schema");

// Middleware
const { requireAuth } = require("../../middleware/auth");
const { validate } = require("../../middleware/validate");
const { csrfCheck } = require("../../middleware/security");
const { rateLimit, enforceQuota, requireBalance } = require("../../middleware/quota");
const { chatTierGate, enforceTokenQuota } = require("../../middleware/chatQuota");
const ah = require("../../utils/asyncHandler");

// Хелпер: баланс проверяем ТОЛЬКО у платных подписчиков.
function requireBalanceIfPaid(req, res, next) {
  if (req.chatTier !== "paid") return next();
  return requireBalance(0.01)(req, res, next);
}

module.exports = {
  express, prisma,
  authC, agentC, agentStatsC, errorC, seoC, projC, learnC, leadC, reviewC,
  subC, supportC, supportChatC, reportC, projFilesC, paymentC, agentSettingsC, githubC,
  siteGenC, showcaseC, leaderboardC, vkC, vkAppC, yandexC, apiKeyC, integC,
  webauthnC, workspaceC,
  llm, llmSettings, referral, blogPosts, getApprovedReviews, reviewSchema,
  requireAuth, validate, csrfCheck, rateLimit, enforceQuota, requireBalance,
  chatTierGate, enforceTokenQuota, ah, requireBalanceIfPaid,
};
