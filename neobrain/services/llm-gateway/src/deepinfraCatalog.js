// =============================================================================
//  Каталог DeepInfra для выбора модели.
//
//  DeepInfra отдаёт /models/list с описанием, контекстом и ценой. Кэшируем на
//  час, показываем только активные text-generation модели с поддержкой tools
//  (агенту нужны function calling; без tools он не сможет править файлы).
//
//  id = "deepinfra:<model_name>" — не пересекается со статическими
//  deepinfra-deepseek-v3/llama. apiModel уходит провайдеру как есть.
// =============================================================================
const CATALOG_URL = "https://api.deepinfra.com/models/list";
const TTL_MS = 60 * 60 * 1000;
const TOOL_TAGS = ["tools", "reasoning", "json", "structured-output", "vision", "multimodal"];

let cache = { at: 0, models: [], byId: new Map() };
let inflight = null;

function modelId(name) {
  return `deepinfra:${name}`;
}

function toModel(raw) {
  if (!raw || raw.type !== "text-generation") return null;
  if (raw.private || raw.deprecated) return null;
  const tags = Array.isArray(raw.tags) ? raw.tags : [];
  if (!tags.includes("tools")) return null;
  const pricing = raw.pricing || {};
  const inputCents = Number(pricing.cents_per_input_token);
  const outputCents = Number(pricing.cents_per_output_token);
  if (!Number.isFinite(inputCents) || !Number.isFinite(outputCents)) return null;
  // cents_per_*_token → USD за 1M токенов: cents * 10000.
  const usdIn = Math.max(0, inputCents * 10000);
  const usdOut = Math.max(0, outputCents * 10000);
  return {
    id: modelId(raw.model_name),
    apiModel: raw.model_name,
    provider: "deepinfra",
    label: raw.model_name,
    description: String(raw.description || "").slice(0, 320),
    contextLength: Number(raw.max_tokens) || null,
    supportsTools: true,
    tags: tags.filter((t) => TOOL_TAGS.includes(t)).slice(0, 6),
    tier: usdOut <= 2 ? "cheap" : "smart",
    usdPer1MInput: Math.round(usdIn * 10000) / 10000,
    usdPer1MOutput: Math.round(usdOut * 10000) / 10000,
  };
}

async function refresh(force = false) {
  if (!force && cache.at && Date.now() - cache.at < TTL_MS) return cache.models;
  if (inflight) return inflight;
  const key = process.env.DEEPINFRA_API_KEY;
  if (!key) return cache.models;
  inflight = (async () => {
    try {
      const resp = await fetch(CATALOG_URL, {
        headers: { Authorization: `Bearer ${key}`, "User-Agent": "NeoBrain/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) throw new Error(`catalog ${resp.status}`);
      const data = await resp.json();
      const models = (Array.isArray(data) ? data : []).map(toModel).filter(Boolean);
      const byId = new Map(models.map((m) => [m.id, m]));
      cache = { at: Date.now(), models, byId };
      console.log(`[deepinfra-catalog] загружено ${models.length} tool-моделей`);
    } catch (err) {
      console.warn("[deepinfra-catalog]:", err.message);
      // Оставляем прошлый кэш: сеть/5xx DeepInfra не должны ломать выбор.
    } finally {
      inflight = null;
    }
    return cache.models;
  })();
  return inflight;
}

function getModel(id) {
  return cache.byId.get(id) || null;
}
function list() {
  return cache.models.slice();
}
function isDynamicId(id) {
  return typeof id === "string" && id.startsWith("deepinfra:");
}

module.exports = { modelId, toModel, refresh, getModel, list, isDynamicId, TTL_MS };
