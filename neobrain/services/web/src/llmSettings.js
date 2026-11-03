// =============================================================================
//  ВНУТРЕННИЕ НАСТРОЙКИ ИИ-ЧАТА (админка).
//
//  Хранятся в JSON-файле data/llm-settings.json (создаётся автоматически с
//  дефолтами) и правятся админом через /neobrain/admin/llm-settings либо
//  API /api/admin/llm-settings. Не трогаем Prisma/БД — настройки должны
//  работать даже если БД недоступна (это конфиг, а не данные).
//
//  Что можно менять:
//    agentModel            — модель агента по умолчанию для платных
//                            (доступные: deepseek-chat, claude-3-5-sonnet)
//    freeTierModel         — модель для гостей и бесплатных аккаунтов
//    temperature           — «температура» генерации (0 — строго, 1 — креативно)
//    maxHistoryMessages    — сколько прошлых сообщений диалога помнить
//    dialogueEnabled       — вкл/выкл многоходовой диалог (историю контекста)
//    systemPreset          — стиль ответа: "assistant" (дружелюбный помощник)
//                            или "engineer" (лаконичный инженер)
//    systemPromptOverride  — если непусто, полностью заменяет системный промпт
// =============================================================================
const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.LLM_SETTINGS_DIR || path.join(__dirname, "..", "data");
const SETTINGS_FILE = path.join(DATA_DIR, "llm-settings.json");

// Доступные модели для выбора в админке/у пользователя (алиасы gateway).
const AVAILABLE_MODELS = {
  "deepseek-chat": "DeepSeek Chat",
  "deepinfra-deepseek-v3": "DeepInfra · DeepSeek V3",
  "deepinfra-llama-33-70b": "DeepInfra · Llama 3.3 70B",
  "claude-3-5-sonnet": "Claude 3.5 Sonnet",
  "mock": "Mock (тестовая заглушка)",
};

const DEFAULT_SETTINGS = {
  agentModel: "deepseek-chat",
  freeTierModel: "deepseek-chat",
  temperature: 0.7,
  maxHistoryMessages: 12,
  dialogueEnabled: true,
  systemPreset: "assistant",
  systemPromptOverride: "",
};

let cache = null;

function readFile() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeFile(data) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), "utf8");
}

function mergeWithDefaults(partial = {}) {
  return { ...DEFAULT_SETTINGS, ...partial };
}

// Текущие настройки (с дефолтами). Кэшируем в памяти — на диск пишем только
// при изменении, а читаем заново после каждого save (кэш сбрасывается).
function get() {
  if (!cache) cache = mergeWithDefaults(readFile());
  return { ...cache };
}

// Сохранить частичные изменения. Возвращает итоговые настройки.
function update(patch = {}) {
  const next = mergeWithDefaults({ ...get(), ...pickValid(patch) });
  writeFile(next);
  cache = next;
  return { ...next };
}

// Валидация/фильтрация: принимаем только известные поля с корректными типами,
// остальное отбрасываем (нельзя "подсунуть" произвольный ключ через API).
function pickValid(patch) {
  const out = {};
  if (typeof patch.agentModel === "string" && AVAILABLE_MODELS[patch.agentModel]) {
    out.agentModel = patch.agentModel;
  }
  if (typeof patch.freeTierModel === "string" && AVAILABLE_MODELS[patch.freeTierModel]) {
    out.freeTierModel = patch.freeTierModel;
  }
  if (typeof patch.temperature === "number" && patch.temperature >= 0 && patch.temperature <= 2) {
    out.temperature = Math.round(patch.temperature * 100) / 100;
  }
  if (typeof patch.maxHistoryMessages === "number" && patch.maxHistoryMessages >= 0 && patch.maxHistoryMessages <= 40) {
    out.maxHistoryMessages = Math.floor(patch.maxHistoryMessages);
  }
  if (typeof patch.dialogueEnabled === "boolean") out.dialogueEnabled = patch.dialogueEnabled;
  if (patch.systemPreset === "assistant" || patch.systemPreset === "engineer") out.systemPreset = patch.systemPreset;
  if (typeof patch.systemPromptOverride === "string" && patch.systemPromptOverride.length <= 2000) {
    out.systemPromptOverride = patch.systemPromptOverride.trim();
  }
  return out;
}

// Сброс к дефолтам (кнопка в админке).
function reset() {
  writeFile({ ...DEFAULT_SETTINGS });
  cache = { ...DEFAULT_SETTINGS };
  return { ...cache };
}

module.exports = { get, update, reset, DEFAULT_SETTINGS, AVAILABLE_MODELS, SETTINGS_FILE };
