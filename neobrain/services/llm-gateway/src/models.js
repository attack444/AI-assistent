// =============================================================================
//  Каталог моделей и их цен.
//  Цена указывается за 1 000 000 токенов в ДОЛЛАРАХ (так публикуют провайдеры).
//  В рубли и с наценкой переводим в pricing.js.
//
//  tier — "класс» модели:
//    "cheap"  — дешёвая, для рутины (генерация мета-тегов, простые правки).
//    "smart"  — мощная, для сложной логики (агент правит архитектуру кода).
//
//  ЧТОБЫ ДОБАВИТЬ МОДЕЛЬ: добавь объект сюда и, если нужен новый провайдер —
//  файл в providers/. Больше нигде править не надо.
// =============================================================================
const MODELS = {
  "deepseek-chat": {
    provider: "deepseek",
    tier: "cheap",
    usdPer1MInput: 0.27, // $0.27 за 1M входных токенов
    usdPer1MOutput: 1.1, // $1.10 за 1M выходных токенов
  },
  "claude-3-5-sonnet": {
    provider: "claude",
    tier: "smart",
    usdPer1MInput: 3.0,
    usdPer1MOutput: 15.0,
  },
  "deepinfra-deepseek-v3": {
    provider: "deepinfra",
    tier: "cheap",
    usdPer1MInput: 0.27,
    usdPer1MOutput: 1.1,
  },
  "deepinfra-llama-33-70b": {
    provider: "deepinfra",
    tier: "smart",
    usdPer1MInput: 0.23,
    usdPer1MOutput: 0.4,
  },
  // MOCK — виртуальная модель для локальной разработки без ключей и без денег.
  // Считает «токены» и возвращает предсказуемый ответ.
  mock: {
    provider: "mock",
    tier: "cheap",
    usdPer1MInput: 0.2,
    usdPer1MOutput: 0.8,
  },
};

// Какую модель выбирать по типу задачи.
// routine → дешёвая; сложная логика → мощная.
// Если ключей провайдера нет — gateway сам подставит "mock" (см. gateway.js).
// DeepSeek — основной провайдер (ключ задан в .env). Claude — опциональный
// резерв (ключ ANTHROPIC_API_KEY пока не задан).
const TASK_MODEL = {
  "meta-gen": "deepseek-chat", // генерация мета
  "seo-audit": "deepseek-chat", // SEO разбор
  agent: "deepseek-chat", // правки кода / диалог чата
  support: "deepseek-chat", // техподдержка
  learn_mentor: "deepseek-chat", // наставник в NeoBrain Learn
  default: "deepseek-chat",
};

// Порядок fallback: deepseek → claude → mock. Ollama удалена из цепочки.
const FALLBACK_ORDER = ["deepseek-chat", "deepinfra-deepseek-v3", "deepinfra-llama-33-70b", "claude-3-5-sonnet", "mock"];

module.exports = { MODELS, TASK_MODEL, FALLBACK_ORDER };
