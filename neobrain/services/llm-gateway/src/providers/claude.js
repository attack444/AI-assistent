// =============================================================================
//  Claude-провайдер (Anthropic Messages API).
//  Ключ берётся из ANTHROPIC_API_KEY. Формат сообщений отличается от OpenAI:
//  системное сообщение уходит отдельным полем `system`.
// =============================================================================
const { estimateTokens } = require("../pricing");
const { fetchWithRetry } = require("../retry");

const API_URL = "https://api.anthropic.com/v1/messages";
// Полное имя модели у Anthropic. Короткий алиас "claude-3-5-sonnet" из models.js
// маппим сюда.
const MODEL_MAP = {
  "claude-3-5-sonnet": "claude-3-5-sonnet-20241022",
};

async function complete({ model, messages }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY не задан");

  const system = messages.find((m) => m.role === "system")?.content;
  const chat = messages.filter((m) => m.role !== "system");

  const resp = await fetchWithRetry(() => fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL_MAP[model] || model,
      max_tokens: 4096,
      system,
      messages: chat.map((m) => ({ role: m.role, content: m.content })),
    }),
  }), { label: "Anthropic" });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`Anthropic ${resp.status}: ${body.slice(0, 200)}`);
  }

  const data = await resp.json();
  const text = data.content?.[0]?.text || "";
  const promptTokens =
    data.usage?.input_tokens ??
    estimateTokens(messages.map((m) => m.content).join("\n"));
  const outputTokens = data.usage?.output_tokens ?? estimateTokens(text);

  return { text, promptTokens, outputTokens };
}

// Потоковая версия. Anthropic использует именованные SSE-события (не
// OpenAI-формат): content_block_delta несёт кусок текста, message_start/
// message_delta несут usage (input/output токены).
async function* completeStream({ model, messages }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY не задан");

  const system = messages.find((m) => m.role === "system")?.content;
  const chat = messages.filter((m) => m.role !== "system");

  const resp = await fetchWithRetry(() => fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL_MAP[model] || model,
      max_tokens: 4096,
      system,
      stream: true,
      messages: chat.map((m) => ({ role: m.role, content: m.content })),
    }),
  }), { label: "Anthropic" });
  if (!resp.ok || !resp.body) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Anthropic ${resp.status}: ${body.slice(0, 200)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let promptTokens = 0;
  let outputTokens = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const dataLine = part.split("\n").find((l) => l.startsWith("data: "));
      if (!dataLine) continue;
      try {
        const obj = JSON.parse(dataLine.slice(6).trim());
        if (obj.type === "message_start") {
          promptTokens = obj.message?.usage?.input_tokens || 0;
        } else if (obj.type === "content_block_delta" && obj.delta?.type === "text_delta") {
          fullText += obj.delta.text;
          yield { delta: obj.delta.text };
        } else if (obj.type === "message_delta") {
          outputTokens = obj.usage?.output_tokens || outputTokens;
        }
      } catch {
        /* skip malformed chunk */
      }
    }
  }
  yield {
    done: true,
    text: fullText,
    promptTokens: promptTokens || estimateTokens(messages.map((m) => m.content).join("\n")),
    outputTokens: outputTokens || estimateTokens(fullText),
  };
}

module.exports = { complete, completeStream };
