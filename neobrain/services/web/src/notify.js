// =============================================================================
//  ЕДИНЫЙ ВХОД ДЛЯ АЛЕРТОВ АДМИНУ: шлём в оба канала параллельно (Telegram +
//  VK) — какой из них настроен/доступен по сети, тот и доставит сообщение.
//  Каждый канал сам решает, настроен ли он (см. telegram.js / vk.js), и
//  никогда не бросает исключение — вызывающий код (оплата, поддержка,
//  мониторинг) не должен падать из-за сбоя уведомления.
// =============================================================================
const telegram = require("./telegram");
const vk = require("./vk");

async function sendAdminAlert(message) {
  const [telegramResult, vkResult] = await Promise.all([
    telegram.sendAdminAlert(message),
    vk.sendAdminAlert(message),
  ]);
  return {
    ok: telegramResult.ok || vkResult.ok,
    telegram: telegramResult,
    vk: vkResult,
  };
}

module.exports = { sendAdminAlert };
