// =============================================================================
//  MOCK-провайдер: работает без интернета и без ключей.
//  Нужен, чтобы разрабатывать и тестировать всю систему бесплатно.
//  Возвращает осмысленный ответ и ЧЕСТНО считает «токены» по длине текста.
// =============================================================================
const { estimateTokens } = require("../pricing");

// Промпт генератора анонсов (cmsController.js) просит строгий формат с
// метками ===SITE===/===TELEGRAM===/===VIDEO=== — без ключей API реальная
// модель это не проверить, поэтому mock отвечает в том же формате: иначе
// локальная разработка/демо этой фичи без ключей всегда деградировала бы
// в "весь ответ в siteText", что выглядело бы как баг, а не как ограничение
// mock-режима.
function isAnnouncementPrompt(messages) {
  return messages.some((m) => m.role === "system" && /===\s*SITE\s*===/i.test(m.content || ""));
}

function mockAnnouncementText(lastUserContent) {
  const topic = lastUserContent.split("\n")[0] || "Обновление";
  return (
    `===SITE===\n[mock] ${topic}. Подробности смотри в тезисах — это заглушка без реального ключа API.\n\n` +
    `===TELEGRAM===\n🔥 [mock] ${topic}\n#5mb2 #neobrain #обновление\n\n` +
    `===VIDEO===\n0-6с: заставка — голос: "[mock] Встречайте обновление!"\n` +
    `6-12с: демонстрация фичи — голос: "[mock] Вот что нового"\n` +
    `12-18с: интерфейс крупным планом — голос: "[mock] Удобно и быстро"\n` +
    `18-24с: до/после — голос: "[mock] Заметная разница"\n` +
    `24-30с: логотип и призыв — голос: "[mock] Попробуйте прямо сейчас"`
  );
}

async function complete({ messages }) {
  const inputText = messages.map((m) => m.content).join("\n");
  const promptTokens = estimateTokens(inputText);
  const last = messages[messages.length - 1]?.content || "";

  const text = isAnnouncementPrompt(messages)
    ? mockAnnouncementText(last)
    : `[mock-ответ] Принял задачу: "${last.slice(0, 120)}". ` +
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
