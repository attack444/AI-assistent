// =============================================================================
//  MOCK-провайдер: работает без интернета и без ключей.
//  Нужен, чтобы разрабатывать и тестировать всю систему бесплатно.
//  Возвращает осмысленный ответ и ЧЕСТНО считает «токены» по длине текста.
// =============================================================================
const { estimateTokens } = require("../pricing");

async function complete({ messages }) {
  const inputText = messages.map((m) => m.content).join("\n");
  const promptTokens = estimateTokens(inputText);

  // Простой предсказуемый «ответ» — эхо + подсказка, что это mock.
  const last = messages[messages.length - 1]?.content || "";
  const text =
    `[mock-ответ] Принял задачу: "${last.slice(0, 120)}". ` +
    `Это ответ MOCK-провайдера (нет ключей API). ` +
    `В проде здесь будет ответ реальной модели.`;

  const outputTokens = estimateTokens(text);
  return { text, promptTokens, outputTokens };
}

// Потоковая версия — отдаёт тот же текст по словам, с небольшой задержкой,
// чтобы фронтенду было на чём проверять SSE-обработку без реальных ключей.
async function* completeStream({ messages }) {
  const inputText = messages.map((m) => m.content).join("\n");
  const promptTokens = estimateTokens(inputText);
  const last = messages[messages.length - 1]?.content || "";
  const text =
    `[mock-ответ] Принял задачу: "${last.slice(0, 120)}". ` +
    `Это ответ MOCK-провайдера (нет ключей API). ` +
    `В проде здесь будет ответ реальной модели.`;

  for (const word of text.split(" ")) {
    await new Promise((r) => setTimeout(r, 15));
    yield { delta: word + " " };
  }
  yield { done: true, text, promptTokens, outputTokens: estimateTokens(text) };
}

module.exports = { complete, completeStream };
