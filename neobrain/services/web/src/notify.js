// =============================================================================
//  ЕДИНЫЙ ВХОД ДЛЯ АЛЕРТОВ АДМИНУ: VK (Telegram убран 2026-10-22 по решению
//  владельца — оставлен VK, т.к. он доступен в РФ без прокси).
//  Каждый канал сам решает, настроен ли он, и никогда не бросает исключение —
//  вызывающий код (оплата, поддержка, мониторинг) не должен падать из-за сбоя
//  уведомления.
// =============================================================================
const vk = require("./vk");

async function sendAdminAlert(message) {
  try {
    const r = await vk.sendAdminAlert(message);
    return { ok: r?.ok || false, vk: r };
  } catch (err) {
    console.error("[notify] VK sendAdminAlert error:", err.message);
    return { ok: false, vk: { ok: false, error: err.message } };
  }
}

module.exports = { sendAdminAlert };
