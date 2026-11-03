// DeepInfra — единый OpenAI-совместимый агрегатор моделей по одному ключу.
// Ключ: DEEPINFRA_API_KEY. Модели задаются gateway-каталогом.
const { estimateTokens } = require("../pricing");
const { fetchWithRetry } = require("../retry");

const API_URL = "https://api.deepinfra.com/v1/openai/chat/completions";
const MAX_OUTPUT_TOKENS = 8192;
const API_MODEL = {
  "deepinfra-deepseek-v3": "deepseek-ai/DeepSeek-V3",
  "deepinfra-llama-33-70b": "meta-llama/Llama-3.3-70B-Instruct-Turbo",
};

function headers(key) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${key}`,
    "User-Agent": "NeoBrain/1.0",
  };
}

async function complete({ model, messages, temperature, tools }) {
  const key = process.env.DEEPINFRA_API_KEY;
  if (!key) throw new Error("DEEPINFRA_API_KEY не задан");
  const body = { model: API_MODEL[model] || model, messages, stream: false, max_tokens: MAX_OUTPUT_TOKENS };
  if (typeof temperature === "number" && temperature >= 0 && temperature <= 2) body.temperature = temperature;
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  const resp = await fetchWithRetry(() => fetch(API_URL, {
    signal: AbortSignal.timeout(30000),
    method: "POST",
    headers: headers(key),
    body: JSON.stringify(body),
  }), { label: "DeepInfra" });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`DeepInfra ${resp.status}: ${text.slice(0, 200)}`);
  }
  const data = await resp.json();
  const msg = data.choices?.[0]?.message || {};
  const text = msg.content || "";
  return {
    text,
    toolCalls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
    finishReason: data.choices?.[0]?.finish_reason || null,
    promptTokens: data.usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join("\n")),
    outputTokens: data.usage?.completion_tokens ?? estimateTokens(text),
  };
}

async function* completeStream({ model, messages, temperature, tools }) {
  const key = process.env.DEEPINFRA_API_KEY;
  if (!key) throw new Error("DEEPINFRA_API_KEY не задан");
  const body = { model: API_MODEL[model] || model, messages, stream: true, max_tokens: MAX_OUTPUT_TOKENS };
  if (typeof temperature === "number" && temperature >= 0 && temperature <= 2) body.temperature = temperature;
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  const resp = await fetchWithRetry(() => fetch(API_URL, {
    signal: AbortSignal.timeout(30000),
    method: "POST",
    headers: headers(key),
    body: JSON.stringify(body),
  }), { label: "DeepInfra" });
  if (!resp.ok || !resp.body) {
    const text = await resp.text().catch(() => "");
    throw new Error(`DeepInfra ${resp.status}: ${text.slice(0, 200)}`);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let usage = null;
  const toolByIndex = new Map();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      for (const line of part.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const payload = line.slice(6).trim();
        if (!payload || payload === "[DONE]") continue;
        let obj;
        try { obj = JSON.parse(payload); } catch { continue; }
        if (obj.usage) usage = obj.usage;
        const deltaObj = obj.choices?.[0]?.delta || {};
        const delta = deltaObj.content || "";
        if (delta) { fullText += delta; yield { delta }; }
        if (Array.isArray(deltaObj.tool_calls)) {
          for (const tc of deltaObj.tool_calls) {
            const idx = tc.index ?? 0;
            const acc = toolByIndex.get(idx) || { id: "", function: { name: "", arguments: "" } };
            if (tc.id) acc.id = tc.id;
            if (tc.function?.name) acc.function.name += tc.function.name;
            if (tc.function?.arguments) acc.function.arguments += tc.function.arguments;
            toolByIndex.set(idx, acc);
          }
        }
      }
    }
  }
  const toolCalls = [...toolByIndex.values()].filter((t) => t.function.name);
  yield {
    type: "done",
    model,
    promptTokens: usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join("\n")),
    outputTokens: usage?.completion_tokens ?? estimateTokens(fullText),
    toolCalls,
  };
}

module.exports = { complete, completeStream };
