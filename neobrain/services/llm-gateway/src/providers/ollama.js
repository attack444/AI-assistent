// Локальный Ollama — бесплатные модели на VPS (экономия токенов).
const OLLAMA_HOST = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:3b";

async function complete({ model, messages }) {
  const modelName = model?.startsWith("ollama-") ? model.slice(7) : OLLAMA_MODEL;
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelName,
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
  const content = data.message?.content || "";
  const promptTokens = data.prompt_eval_count || 0;
  const completionTokens = data.eval_count || 0;
  return {
    content,
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}

module.exports = { complete };
