// =============================================================================
//  Model Router: выбирает модель по типу задачи + доступности.
//  Цель: рутина — на дешёвую, сложное — на умную, если нет — fallback.
// =============================================================================

// Какую модель предпочитаем для типа задачи.
// "smart" — Claude (дорогая, умная). "cheap" — DeepSeek (дешёвая, быстрая).
// "mock" — заглушка (нет ключей/баланса).
const TASK_PREFERENCES = {
  // Сложные задачи (код, архитектура) — нужна умная модель.
  agent: ["smart", "cheap", "mock"],
  "code-review": ["smart", "cheap", "mock"],
  "site-generate": ["smart", "cheap", "mock"],
  // Рутина (мета, SEO, поддержка) — дешёвая.
  "meta-gen": ["cheap", "mock"],
  "seo-audit": ["cheap", "mock"],
  support: ["cheap", "mock"],
  learn_mentor: ["cheap", "mock"],
  // Дефолт.
  default: ["cheap", "smart", "mock"],
};

// Какие модели относятся к какому tier.
const TIER_MODELS = {
  smart: ["claude-3-5-sonnet", "deepinfra-llama-33-70b"],
  cheap: ["deepseek-chat", "deepinfra-deepseek-v3"],
  mock: ["mock"],
};

// Тариф → разрешённые tier'ы (гость не получит Claude).
const TIER_ALLOWED = {
  guest: ["cheap", "mock"],   // гости только на дешёвой/мок
  free: ["cheap", "mock"],
  paid: ["smart", "cheap", "mock"],
};

/**
 * Выбрать модель для задачи.
 * @param {object} opts
 * @param {string} opts.taskType — agent | meta-gen | ...
 * @param {string} opts.userTier — guest | free | paid
 * @param {string} [opts.forceModel] — явный выбор пользователя (если доступен)
 * @param {Array<{id:string, available:boolean}>} [opts.availableModels] — статус с gateway
 * @returns {{model: string, reason: string}}
 */
function pickModel({ taskType = "default", userTier = "free", forceModel, availableModels } = {}) {
  // 1. Какие tier разрешены этому тарифу?
  const allowedTiers = TIER_ALLOWED[userTier] || TIER_ALLOWED.free;

  // 2. Явный выбор пользователя — только если его tier разрешён тарифом.
  // Раньше forceModel обходил TIER_ALLOWED, и free-аккаунт получал Claude.
  if (forceModel) {
    const forcedTier = Object.keys(TIER_MODELS).find((tier) => TIER_MODELS[tier].includes(forceModel));
    if (forcedTier && allowedTiers.includes(forcedTier)) {
      if (!availableModels || !Array.isArray(availableModels)) {
        return { model: forceModel, reason: "user_choice" };
      }
      const found = availableModels.find((m) => m.id === forceModel);
      if (found && found.available) return { model: forceModel, reason: "user_choice" };
    }
    // Недоступна/не разрешена — идём к fallback, не раскрывая ошибку модели.
  }

  // 3. Предпочтения для типа задачи.
  const prefs = TASK_PREFERENCES[taskType] || TASK_PREFERENCES.default;

  // 4. Проходим по предпочтениям, ищем первую доступную.
  for (const tier of prefs) {
    if (!allowedTiers.includes(tier)) continue;
    const candidates = TIER_MODELS[tier] || [];
    for (const modelId of candidates) {
      if (!availableModels || !Array.isArray(availableModels)) {
        return { model: modelId, reason: "preferred_" + tier };
      }
      const found = availableModels.find((m) => m.id === modelId);
      if (found && found.available) return { model: modelId, reason: "preferred_" + tier };
    }
  }

  // 5. Совсем ничего не нашли — mock (всегда доступен).
  return { model: "mock", reason: "fallback_mock" };
}

module.exports = { pickModel, TASK_PREFERENCES, TIER_ALLOWED, TIER_MODELS };
