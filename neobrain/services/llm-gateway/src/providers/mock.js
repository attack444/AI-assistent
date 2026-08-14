// =============================================================================
//  MOCK-провайдер: работает без интернета и без ключей.
//  Нужен, чтобы разрабатывать и тестировать всю систему бесплатно.
//  Возвращает осмысленный ответ и ЧЕСТНО считает «токены» по длине текста.
// =============================================================================
const { estimateTokens } = require("../pricing");
const { buildArtifact } = require("../buildTemplates");

async function complete({ messages, taskType }) {
  const inputText = messages.map((m) => m.content).join("\n");
  const promptTokens = estimateTokens(inputText);
  const last = messages[messages.length - 1]?.content || "";

  let text;
  if (taskType === "build") {
    // Для задач автономного инженера возвращаем РЕАЛЬНЫЙ рабочий артефакт
    // (JSON {summary, files:[{path,content}]}), чтобы протестировать весь
    // пайплайн (генерация → песочница → verify → превью) без ключей API.
    // С реальным ключом DeepSeek здесь будет кастомный код под запрос.
    text = JSON.stringify(buildArtifact(last));
  } else {
    text =
      `[mock-ответ] Принял задачу: "${last.slice(0, 120)}". ` +
      `Это ответ MOCK-провайдера (нет ключей API). ` +
      `В проде здесь будет ответ реальной модели.`;
  }

  const outputTokens = estimateTokens(text);
  return { text, promptTokens, outputTokens };
}

module.exports = { complete };
