// =============================================================================
//  DeepSeek-провайдер (OpenAI-совместимый API).
//  Ключ берётся из DEEPSEEK_API_KEY. Если ключа нет — этот провайдер бросит
//  ошибку, и gateway сделает fallback (в итоге на mock).
// =============================================================================
const { estimateTokens } = require("../pricing");
const { fetchWithRetry } = require("../retry");

const API_URL = "https://api.deepseek.com/chat/completions";

// Оценка токенов при отсутствии usage: content может быть строкой ИЛИ
// массивом content-частей (vision: text + image_url) — берём только текст.
function messageText(m) {
  if (typeof m.content === "string") return m.content;
  if (Array.isArray(m.content)) {
    return m.content.filter((p) => p && p.type === "text").map((p) => p.text || "").join("\n");
  }
  return "";
}

// Лимит вывода. deepseek-chat по умолчанию ограничен 4096 токенами вывода,
// но генерация целого сайта (index.html + css/js в экранированном JSON) легко
// выходит за этот предел, и ответ обрезается -> невалидный JSON. Поэтому
// явно запрашиваем максимум (8192) для задач с большим выводом.
const MAX_OUTPUT_TOKENS = 8192;

async function complete({ model, messages, temperature, tools }) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY не задан");

  const body = { model, messages, stream: false, max_tokens: MAX_OUTPUT_TOKENS };
  if (typeof temperature === "number" && temperature >= 0 && temperature <= 2) body.temperature = temperature;
  // Нативные вызовы инструментов (2026-10-31). Раньше агент «угадывал» вызов
  // инструмента по тексту ответа: модель отвечала прозой, эвристика решала
  // «это не JSON» и цикл заканчивался на первом шаге — файлы не создавались.
  // Теперь инструменты передаются модели штатно (OpenAI-совместимый формат).
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }

  // Node 22 имеет глобальный fetch — внешние зависимости не нужны.
  const resp = await fetchWithRetry(() => fetch(API_URL, {
      signal: AbortSignal.timeout(30000),
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  }), { label: "DeepSeek" });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`DeepSeek ${resp.status}: ${body.slice(0, 200)}`);
  }

  const data = await resp.json();
  const text = data.choices?.[0]?.message?.content || "";
  // Провайдер обычно возвращает usage — берём его; иначе оцениваем сами.
  const promptTokens =
    data.usage?.prompt_tokens ??
    estimateTokens(messages.map(messageText).join("\n"));
  const outputTokens = data.usage?.completion_tokens ?? estimateTokens(text);

  // Нативные вызовы инструментов: если они есть, текст может быть пустым,
  // а работа продолжается в цикле оркестратора.
  const msg = data.choices?.[0]?.message || {};
  const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  const finishReason = data.choices?.[0]?.finish_reason || null;
  return { text, toolCalls, finishReason, promptTokens, outputTokens };
}

// Потоковая версия: OpenAI-совместимый SSE-формат
// (data: {"choices":[{"delta":{"content":"..."}}]}\n\n ... data: [DONE]).
// Отдаёт куски текста по мере поступления; в конце — итоговую статистику.
async function* completeStream({ model, messages, temperature, tools }) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY не задан");

  const body = { model, messages, stream: true, max_tokens: MAX_OUTPUT_TOKENS };
  if (typeof temperature === "number" && temperature >= 0 && temperature <= 2) body.temperature = temperature;
  // Нативные вызовы инструментов и в стриме: без этого чат (он ходит через
  // /complete/stream) не мог бы менять файлы, только объяснять.
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }

  const resp = await fetchWithRetry(() => fetch(API_URL, {
      signal: AbortSignal.timeout(30000),
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  }), { label: "DeepSeek" });
  if (!resp.ok || !resp.body) {
    const body = await resp.text().catch(() => "");
    throw new Error(`DeepSeek ${resp.status}: ${body.slice(0, 200)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let usage = null;
  // Вызовы инструментов приходят в стриме кусками: index → накопленный вызов
  // (id/name приходят первым чанком, JSON-аргументы — по частям).
  const toolCallsByIndex = new Map();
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
        try {
          const obj = JSON.parse(payload);
          if (obj.usage) usage = obj.usage;
          const deltaObj = obj.choices?.[0]?.delta || {};
          const delta = deltaObj.content || "";
          if (delta) {
            fullText += delta;
            yield { delta };
          }
          if (Array.isArray(deltaObj.tool_calls)) {
            for (const tc of deltaObj.tool_calls) {
              const idx = Number.isInteger(tc.index) ? tc.index : toolCallsByIndex.size;
              const acc = toolCallsByIndex.get(idx) || {
                id: "",
                type: "function",
                function: { name: "", arguments: "" },
              };
              if (tc.id) acc.id = tc.id;
              if (tc.type) acc.type = tc.type;
              if (tc.function?.name) acc.function.name = tc.function.name;
              if (tc.function?.arguments) acc.function.arguments += tc.function.arguments;
              toolCallsByIndex.set(idx, acc);
            }
          }
        } catch {
          /* skip malformed chunk */
        }
      }
    }
  }
  const toolCalls = [...toolCallsByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v)
    .filter((tc) => tc.function && tc.function.name);
  yield {
    done: true,
    text: fullText,
    promptTokens: usage?.prompt_tokens ?? estimateTokens(messages.map(messageText).join("\n")),
    outputTokens: usage?.completion_tokens ?? estimateTokens(fullText),
    toolCalls,
  };
}

module.exports = { complete, completeStream };
