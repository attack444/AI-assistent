// =============================================================================
//  Админ-контроллер внутренних настроек ИИ-чата (см. llmSettings.js).
//  Позволяет админу менять модель по умолчанию, температуру, многоходовость
//  и системный промпт — без правки кода и без пересборки контейнера.
// =============================================================================
const llmSettings = require("../llmSettings");

// GET /api/admin/llm-settings — текущие настройки + каталог доступных моделей.
function get(_req, res) {
  res.json({
    ok: true,
    settings: llmSettings.get(),
    availableModels: llmSettings.AVAILABLE_MODELS,
    defaults: llmSettings.DEFAULT_SETTINGS,
  });
}

// PUT /api/admin/llm-settings — сохранить изменения (валидация в llmSettings).
function update(req, res) {
  const settings = llmSettings.update(req.body?.settings || req.body || {});
  res.json({ ok: true, settings });
}

// POST /api/admin/llm-settings/reset — вернуть дефолты.
function reset(_req, res) {
  const settings = llmSettings.reset();
  res.json({ ok: true, settings });
}

module.exports = { get, update, reset };
