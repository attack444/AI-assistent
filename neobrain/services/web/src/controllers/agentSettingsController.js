// =============================================================================
//  ПОЛЬЗОВАТЕЛЬСКИЕ НАСТРОЙКИ ИИ-ЧАТА.
//
//  Каждый зарегистрированный пользователь может настроить чат под себя:
//    model        — какая модель отвечает (deepseek-chat / claude-3-5-sonnet);
//    temperature  — «температура» (0 — строго/точно, 1 — креативно/разговорчиво);
//    tone         — стиль ответа: "assistant" (дружелюбный) или "engineer" (лаконичный);
//    dialogue     — помнить ли историю диалога (многоходовость).
//
//  Храним в Redis (usr:llm:<userId>) — быстрый доступ, не плодим колонки в БД
//  и не требуем миграций. Гость не может сохранить настройки (нет userId),
//  но может передавать их в каждом запросе (см. agentController.js).
// =============================================================================
const redis = require("../redis");
const llmSettings = require("../llmSettings");

const rkey = (userId) => `usr:llm:${userId}`;
const TTL_SEC = 60 * 60 * 24 * 90; // 90 дней

// Дефолты пользовательских настроек — наследуют внутренние (админские) значения.
function defaults() {
  const s = llmSettings.get();
  return {
    model: s.agentModel,
    temperature: s.temperature,
    tone: s.systemPreset,
    dialogue: s.dialogueEnabled,
  };
}

// Доступные пользователю модели (совпадает с внутренним каталогом).
function allowedModels() {
  return Object.keys(llmSettings.AVAILABLE_MODELS);
}

// Достать настройки пользователя (с дефолтами). Безопасно при недоступном Redis.
async function getUserSettings(userId) {
  const d = defaults();
  if (!userId) return d;
  try {
    const raw = await redis.get(rkey(userId));
    if (!raw) return d;
    const p = JSON.parse(raw);
    return { ...d, ...p };
  } catch (e) {
    console.error("[agentSettings] getUserSettings:", e.message);
    return d;
  }
}

// Сохранить настройки пользователя (валидируем поля). Redis сбойнул — не фатально,
// просто не сохраним; отвечаем текущими настройками.
async function saveUserSettings(userId, patch = {}) {
  if (!userId) throw new Error("нужен вход");
  const current = await getUserSettings(userId);
  const next = { ...current, ...pickValid(patch) };
  await redis.set(rkey(userId), JSON.stringify(next), "EX", TTL_SEC);
  return next;
}

// GET /api/agent/settings — что сейчас настроено у пользователя.
async function getSettings(req, res) {
  const settings = await getUserSettings(req.user?.id);
  res.json({ ok: true, settings, allowedModels: allowedModels() });
}

// PUT /api/agent/settings — сохранить настройки (только авторизованные).
async function putSettings(req, res) {
  const next = await saveUserSettings(req.user.id, req.body?.settings || req.body || {});
  res.json({ ok: true, settings: next, allowedModels: allowedModels() });
}

// Валидация: принимаем только известные поля с корректными значениями.
function pickValid(patch) {
  const out = {};
  if (typeof patch.model === "string" && allowedModels().includes(patch.model)) out.model = patch.model;
  if (typeof patch.temperature === "number" && patch.temperature >= 0 && patch.temperature <= 2) {
    out.temperature = Math.round(patch.temperature * 100) / 100;
  }
  if (patch.tone === "assistant" || patch.tone === "engineer") out.tone = patch.tone;
  if (typeof patch.dialogue === "boolean") out.dialogue = patch.dialogue;
  return out;
}

module.exports = { getSettings, putSettings, getUserSettings, defaults, allowedModels };
