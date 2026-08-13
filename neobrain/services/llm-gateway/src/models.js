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
  // Локальная Ollama на VPS — $0, приоритет для рутины.
  "ollama-qwen3b": {
    provider: "ollama",
    tier: "cheap",
    usdPer1MInput: 0,
    usdPer1MOutput: 0,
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
const TASK_MODEL = {
  "meta-gen": "ollama-qwen3b", // генерация мета — локально
  "seo-audit": "ollama-qwen3b", // SEO разбор — локально
  agent: "claude-3-5-sonnet", // правки кода — мощная (или deepseek при отсутствии Claude)
  support: "ollama-qwen3b", // техподдержка — локально
  learn_mentor: "ollama-qwen3b", // наставник в NeoBrain Learn
  default: "ollama-qwen3b",
};

// Порядок fallback: local → cloud → mock.
const FALLBACK_ORDER = ["ollama-qwen3b", "deepseek-chat", "claude-3-5-sonnet", "mock"];

module.exports = { MODELS, TASK_MODEL, FALLBACK_ORDER };
