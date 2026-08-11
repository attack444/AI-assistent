// Локальный Ollama — бесплатные модели на VPS (экономия токенов).
const OLLAMA_HOST = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:3b";

async function complete({ messages }) {
  // Раньше здесь пытались вывести имя модели Ollama из id каталога
  // ("ollama-qwen3b".slice(7) => "qwen3b"), но реально в Ollama модель
  // называется иначе (напр. "qwen2.5:3b") — Ollama отвечал 404, gateway
  // тихо уходил в fallback на платный DeepSeek, и локальная модель НИКОГДА
  // не использовалась. Единственный источник имени модели — OLLAMA_MODEL.
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      messages,
      stream: false,
      options: { num_predict: 2048 },
    }),
    signal: AbortSignal.timeout(Number(process.env.OLLAMA_TIMEOUT_MS || 120000)),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  // Форма ответа должна совпадать с остальными провайдерами (see
  // deepseek.js/claude.js): { text, promptTokens, outputTokens }. Раньше
  // возвращался { content, usage: {...} } — gateway.js читает r.text и
  // r.promptTokens/r.outputTokens напрямую, так что даже при удачном ответе
  // Ollama они уходили как undefined.
  return {
    text: data.message?.content || "",
    promptTokens: data.prompt_eval_count || 0,
    outputTokens: data.eval_count || 0,
  };
}

// Потоковая версия. Ollama со stream:true отдаёт НЕ SSE, а построчный NDJSON:
// каждая строка — отдельный JSON-объект {"message":{"content":"..."},"done":false},
// последняя строка {"done":true, prompt_eval_count, eval_count} несёт итоги.
async function* completeStream({ messages }) {
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      messages,
      stream: true,
      options: { num_predict: 2048 },
    }),
    signal: AbortSignal.timeout(Number(process.env.OLLAMA_TIMEOUT_MS || 120000)),
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama ${res.status}: ${text.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let promptTokens = 0;
  let outputTokens = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        const delta = obj.message?.content || "";
        if (delta) {
          fullText += delta;
          yield { delta };
        }
        if (obj.done) {
          promptTokens = obj.prompt_eval_count || 0;
          outputTokens = obj.eval_count || 0;
        }
      } catch {
        /* skip malformed line */
      }
    }
  }
  yield { done: true, text: fullText, promptTokens, outputTokens };
}

module.exports = { complete, completeStream };
