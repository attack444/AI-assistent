// =============================================================================
//  LLM-клиент агента: ходит в llm-gateway с taskType="build", парсит из ответа
//  JSON {summary, files:[{path,content}]}. Логирует расход в token_logs.
// =============================================================================
const GATEWAY = process.env.LLM_GATEWAY_URL || "http://127.0.0.1:8090";

// Достаём JSON из ответа модели (учитываем ```json ... ``` и мусор вокруг).
function parseFilesJson(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  if (s !== -1 && e !== -1) t = t.slice(s, e + 1);
  const obj = JSON.parse(t);
  if (!Array.isArray(obj.files) || obj.files.length === 0) throw new Error("нет files[] в ответе модели");
  return { summary: obj.summary || "", files: obj.files };
}

// Один вызов генерации: prompt + (при повторе) прошлые ошибки + repomap-контекст.
// repomap — компактная карта уже существующих файлов (паттерн Aider): даём
// модели структуру проекта без дампа всего кода → экономия токенов.
async function generate({ prompt, kind, previousError, repomap }) {
  const system =
    "Ты — senior веб-инженер. Сгенерируй самодостаточный статический проект " +
    "(HTML+CSS+JS в одном index.html, без внешних зависимостей и без сети). " +
    "Верни ТОЛЬКО JSON вида {\"summary\":\"...\",\"files\":[{\"path\":\"index.html\",\"content\":\"...\"}]}.";
  const user =
    `Тип: ${kind}. Задача: ${prompt}` +
    (repomap ? `\n\nТекущая структура проекта (карта символов):\n${repomap}` : "") +
    (previousError ? `\n\nПри прошлой проверке были ошибки, исправь их:\n${previousError}` : "");

  const resp = await fetch(`${GATEWAY}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ taskType: "build", messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ] }),
  });
  if (!resp.ok) throw new Error(`gateway ${resp.status}`);
  const r = await resp.json();
  const parsed = parseFilesJson(r.text);
  return {
    ...parsed,
    model: r.model,
    costRub: Number(r.costRub || 0),
    promptTokens: r.promptTokens || 0,
    outputTokens: r.outputTokens || 0,
  };
}

module.exports = { generate, parseFilesJson };
