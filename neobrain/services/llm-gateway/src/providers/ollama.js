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

module.exports = { complete };
