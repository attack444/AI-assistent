// =============================================================================
//  ЯДРО ШЛЮЗА: единая точка обращения к любой модели.
//  Задача gateway:
//    1) по типу задачи выбрать модель (routine → дешёвая, сложная → мощная);
//    2) вызвать провайдера, при ошибке — fallback на следующую модель;
//    3) посчитать реальную стоимость в рублях;
//    4) вернуть текст + метрики (модель, токены, цена).
//  Логирование в БД делает web/worker (у них есть prisma) — gateway остаётся
//  без зависимости от БД и легко масштабируется.
// =============================================================================
const { MODELS, TASK_MODEL, FALLBACK_ORDER } = require("./models");
const pricing = require("./pricing");
const catalog = require("./deepinfraCatalog");

function modelMeta(modelId) {
  return MODELS[modelId] || catalog.getModel(modelId) || null;
}

async function refreshCatalog(force = false) {
  return catalog.refresh(force);
}

const providers = {
  mock: require("./providers/mock"),
  deepseek: require("./providers/deepseek"),
  claude: require("./providers/claude"),
  deepinfra: require("./providers/deepinfra"),
};

// --- CIRCUIT BREAKER ------------------------------------------------------
// Если провайдер вернул 401 (нет ключа) или 402 (нет баланса) — помечаем его
// «приоритетно нездоровым». Раньше такой провайдер ИСКЛЮЧАЛСЯ из цепочки
// (hasKey возвращал false) на 15 минут: одна разовая ошибка глушила модель,
// и все ответы уходили в mock — именно это произошло 2026-10-30, когда при
// живом ключе чат отвечал «это ответ MOCK-провайдера».
//
// Теперь провайдер НЕ исключается: он просто ставится в конец цепочки (перед
// mock) и пробуется снова. Успешный ответ сразу снимает пометку. Таймаут
// снижен до 2 минут, чтобы разовая ошибка не влияла на пользователя долго.
const DOWN_PROVIDERS = new Map(); // provider -> timestamp восстановления
const DOWN_TIMEOUT_MS = 2 * 60 * 1000;

function markProviderDown(providerName, reason) {
  DOWN_PROVIDERS.set(providerName, { until: Date.now() + DOWN_TIMEOUT_MS, reason: reason || "temporary" });
  console.warn("[gateway] Провайдер " + providerName + " помечен нездоровым на 2 мин: " + (reason || "unknown"));
}

function markProviderUp(providerName) {
  if (DOWN_PROVIDERS.delete(providerName)) {
    console.log("[gateway] Провайдер " + providerName + " восстановлен — пометка снята");
  }
}

function getProviderStatus(providerName) {
  const v = DOWN_PROVIDERS.get(providerName);
  if (!v) return { down: false };
  if (Date.now() < v.until) return { down: true, reason: v.reason, until: v.until };
  DOWN_PROVIDERS.delete(providerName);
  return { down: false };
}

// --- БАЛАНС DEEPINFRA ------------------------------------------------------
// Ключ может быть валиден, а баланс — нулевым: тогда модели DeepInfra вернут
// 402, а пользователь уже потратит бесплатную попытку. Проверяем реальный
// баланс (/v1/me?checklist=true) с кэшем 5 минут. Сеть/5xx — fail-open:
// не блокируем модели из-за временной недоступности billing-API.
const BALANCE_TTL_MS = 5 * 60 * 1000;
let deepinfraBalance = { at: 0, value: null, checked: false, error: null };
let balanceProbe = null;

async function refreshDeepInfraBalance({ force = false } = {}) {
  if (!process.env.DEEPINFRA_API_KEY) return deepinfraBalance;
  if (!force && Date.now() - deepinfraBalance.at < BALANCE_TTL_MS) return deepinfraBalance;
  if (balanceProbe) return balanceProbe;
  balanceProbe = (async () => {
    try {
      const value = await providers.deepinfra.getBalance();
      deepinfraBalance = { at: Date.now(), value, checked: true, error: null };
    } catch (err) {
      // Значение не сбрасываем: если баланс уже был подтверждён нулевым —
      // модель остаётся недоступной, пока не проверим успешно снова.
      deepinfraBalance = { ...deepinfraBalance, at: Date.now(), error: err.message };
      console.warn("[gateway] DeepInfra balance:", err.message);
    } finally {
      balanceProbe = null;
    }
    return deepinfraBalance;
  })();
  return balanceProbe;
}

// Есть ли у нас реальный ключ для провайдера этой модели?
function hasKey(modelId) {
  const p = modelMeta(modelId)?.provider;
  if (p === "deepseek") return !!process.env.DEEPSEEK_API_KEY;
  if (p === "claude") return !!process.env.ANTHROPIC_API_KEY;
  if (p === "deepinfra") return !!process.env.DEEPINFRA_API_KEY;
  return true; // mock всегда доступен
}

// Выбор модели по типу задачи с учётом наличия ключей.
function pickModel(taskType, forceModel) {
  if (forceModel && modelMeta(forceModel)) return forceModel;
  const preferred = TASK_MODEL[taskType] || TASK_MODEL.default;
  if (hasKey(preferred)) return preferred;
  // Нет ключа для предпочтительной — берём первую доступную из fallback.
  return FALLBACK_ORDER.find((m) => hasKey(m)) || "mock";
}

// Построить очередь попыток: выбранная модель + остальные доступные (fallback).
function buildChain(primary, forced = false) {
  // Явный выбор пользователя не подменяем: он должен получить именно эту
  // модель (или честную ошибку), а не «тихий» fallback на другую.
  if (forced) return [primary];
  const chain = [primary];
  for (const m of FALLBACK_ORDER) {
    if (m !== primary && hasKey(m)) chain.push(m);
  }
  if (!chain.includes("mock")) chain.push("mock"); // mock — последний рубеж
  // Нездоровые провайдеры пробуем последними (mock — всегда в самом конце).
  // Раньше они вообще исключались и «залипали» до истечения таймаута.
  chain.sort((a, b) => {
    if (a === "mock") return 1;
    if (b === "mock") return -1;
    const da = getProviderStatus(modelMeta(a)?.provider).down ? 1 : 0;
    const db = getProviderStatus(modelMeta(b)?.provider).down ? 1 : 0;
    return da - db;
  });
  return chain;
}

// Основной вызов: прогоняем цепочку моделей, пока какая-то не ответит.
// temperature — «температура» генерации (0 — строго, 1 — креативно).
// Пробрасывается провайдерам, которые её поддерживают (deepseek/claude).
async function complete({ taskType = "default", messages = [], forceModel, temperature, tools } = {}) {
  const primary = pickModel(taskType, forceModel);
  const chain = buildChain(primary, !!forceModel && !!modelMeta(forceModel));

  let lastError;
  for (const modelId of chain) {
    const meta = modelMeta(modelId) || MODELS.mock;
    const provider = providers[meta.provider];
    try {
      const r = await provider.complete({ model: meta.apiModel || modelId, messages, temperature, tools });
      markProviderUp(meta.provider);
      return {
        ok: true,
        model: modelId,
        tier: meta.tier,
        text: r.text,
        // Нативные вызовы инструментов: если модель вернула tool_calls,
        // текст может быть пустым, а работа продолжается в оркестраторе.
        toolCalls: Array.isArray(r.toolCalls) ? r.toolCalls : [],
        finishReason: r.finishReason || null,
        promptTokens: r.promptTokens,
        outputTokens: r.outputTokens,
        costRub: pricing.costRub(modelId, r.promptTokens, r.outputTokens),
        usedFallback: modelId !== primary,
      };
    } catch (err) {
      lastError = err;
      const msg = String(err && err.message || "");
      if (msg.includes("402") || msg.includes("401") || msg.includes("403")) {
        const reason = msg.includes("402") ? "no_balance" : "no_key";
        markProviderDown(meta.provider, reason);
      }
      // Пробуем следующую модель в цепочке.
    }
  }
  // Сюда попадём только если даже mock упал (почти невозможно).
  throw new Error(`Все модели недоступны: ${lastError?.message}`);
}

// Потоковая версия complete(): те же выбор модели/fallback-цепочка, но
// отдаёт кусочки текста по мере поступления (для чата в реальном времени).
// Fallback на следующую модель работает ТОЛЬКО пока не отправлен ни один
// кусок клиенту — если модель начала отвечать и упала посередине, стрим
// просто завершается ошибкой (переиграть с другой моделью посреди уже
// показанного клиенту текста было бы хуже, чем честно сообщить об ошибке).
async function* completeStream({ taskType = "default", messages = [], forceModel, temperature, tools } = {}) {
  const primary = pickModel(taskType, forceModel);
  const chain = buildChain(primary, !!forceModel && !!modelMeta(forceModel));

  let lastError;
  for (const modelId of chain) {
    const meta = modelMeta(modelId) || MODELS.mock;
    const provider = providers[meta.provider];
    if (typeof provider.completeStream !== "function") continue;
    let startedStreaming = false;
    try {
      for await (const chunk of provider.completeStream({ model: meta.apiModel || modelId, messages, temperature, tools })) {
        if (chunk.done) {
          yield {
            type: "done",
            model: modelId,
            tier: meta.tier,
            promptTokens: chunk.promptTokens,
            outputTokens: chunk.outputTokens,
            costRub: pricing.costRub(modelId, chunk.promptTokens, chunk.outputTokens),
            usedFallback: modelId !== primary,
            // Нативные вызовы инструментов: модель может вернуть tool_calls
            // вместо текста, работа продолжится в оркестраторе.
            toolCalls: Array.isArray(chunk.toolCalls) ? chunk.toolCalls : [],
          };
          return;
        }
        startedStreaming = true;
        yield { type: "delta", model: modelId, delta: chunk.delta };
      }
      return;
    } catch (err) {
      lastError = err;
      const msg = String(err && err.message || "");
      if (msg.includes("402") || msg.includes("401") || msg.includes("403")) {
        const reason = msg.includes("402") ? "no_balance" : "no_key";
        markProviderDown(meta.provider, reason);
      }
      if (startedStreaming) {
        yield { type: "error", error: err.message };
        return;
      }
      // ничего не отправили клиенту — можно честно попробовать следующую модель
    }
  }
  yield { type: "error", error: `Все модели недоступны: ${lastError?.message}` };
}


// Публичный статус моделей для UI (используется web-сервисом).
function providerAvailability(provider) {
  if (provider === "deepseek") {
    if (!process.env.DEEPSEEK_API_KEY) return { available: false, reason: "no_api_key" };
    const st = getProviderStatus("deepseek");
    return st.down ? { available: false, reason: st.reason || "temporary" } : { available: true, reason: null };
  }
  if (provider === "claude") {
    if (!process.env.ANTHROPIC_API_KEY) return { available: false, reason: "no_api_key" };
    const st = getProviderStatus("claude");
    return st.down ? { available: false, reason: st.reason || "temporary" } : { available: true, reason: null };
  }
  if (provider === "deepinfra") {
    if (!process.env.DEEPINFRA_API_KEY) return { available: false, reason: "no_api_key" };
    if (deepinfraBalance.checked && deepinfraBalance.value != null && deepinfraBalance.value <= 0) {
      return { available: false, reason: "no_balance" };
    }
    const st = getProviderStatus("deepinfra");
    return st.down ? { available: false, reason: st.reason || "temporary" } : { available: true, reason: null };
  }
  return { available: true, reason: null };
}

function statusFor(id, meta) {
  const { available, reason } = providerAvailability(meta.provider);
  return {
    id,
    tier: meta.tier,
    provider: meta.provider,
    available,
    reason,
    label: meta.label || id,
    description: meta.description || null,
    contextLength: meta.contextLength || null,
    supportsTools: meta.supportsTools !== false,
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    priceRubPer1M: pricing.priceRubPer1M(id),
  };
}

function getModelsStatus() {
  const out = [];
  const seen = new Set();
  for (const [id, meta] of Object.entries(MODELS)) {
    out.push(statusFor(id, meta));
    seen.add(id);
  }
  for (const meta of catalog.list()) {
    if (seen.has(meta.id)) continue;
    out.push(statusFor(meta.id, meta));
  }
  return out;
}

module.exports = {
  complete,
  completeStream,
  getModelsStatus,
  refreshCatalog,
  refreshDeepInfraBalance,
  pickModel,
  buildChain,
  MODELS,
  markProviderDown,
};
