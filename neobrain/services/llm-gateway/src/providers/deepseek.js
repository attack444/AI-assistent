// =============================================================================
//  DeepSeek-провайдер (OpenAI-совместимый API).
//  Ключ берётся из DEEPSEEK_API_KEY. Если ключа нет — этот провайдер бросит
//  ошибку, и gateway сделает fallback (в итоге на mock).
// =============================================================================
const { estimateTokens } = require("../pricing");
const { fetchWithRetry } = require("../retry");

const API_URL = "https://api.deepseek.com/chat/completions";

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
    estimateTokens(messages.map((m) => m.content).join("\n"));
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
async function* completeStream({ model, messages, temperature }) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY не задан");

  const body = { model, messages, stream: true, max_tokens: MAX_OUTPUT_TOKENS };
  if (typeof temperature === "number" && temperature >= 0 && temperature <= 2) body.temperature = temperature;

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
          const delta = obj.choices?.[0]?.delta?.content || "";
          if (delta) {
            fullText += delta;
            yield { delta };
          }
        } catch {
          /* skip malformed chunk */
        }
      }
    }
  }
  yield {
    done: true,
    text: fullText,
    promptTokens: usage?.prompt_tokens ?? estimateTokens(messages.map((m) => m.content).join("\n")),
    outputTokens: usage?.completion_tokens ?? estimateTokens(fullText),
  };
}

module.exports = { complete, completeStream };
