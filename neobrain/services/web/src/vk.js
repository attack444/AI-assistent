// =============================================================================
//  VK-УВЕДОМЛЕНИЯ АДМИНУ.
//  Запасной/основной канал алертов — Telegram у нас на этом VPS не проходит
//  по сети (см. telegram.js), а VK как российский сервис должен быть доступен
//  без прокси. Метод messages.send через access_token сообщества (группы).
//
//  Настройка:
//    1) Создай сообщество (группу) VK, если его ещё нет.
//    2) Управление сообществом → Работа с API → Ключи доступа → создать ключ
//       с правом "Сообщения сообщества" → VK_COMMUNITY_TOKEN.
//    3) Управление сообществом → Сообщения → включи "Сообщения от сообщества".
//    4) Напиши сообществу от своего аккаунта хотя бы раз (VK требует, чтобы
//       диалог был начат — иначе сообщество не может писать первым) и узнай
//       свой числовой user_id (vk.com/id<число> или через @userinfobot-аналоги
//       типа vk.com/dev — самый простой способ: Настройки → Общее → в конце
//       страницы указан ID, либо просто открой vk.com/id и посмотри в адресе
//       после логина) → VK_ADMIN_USER_ID.
//    5) Добавь оба значения в .env:
//         VK_COMMUNITY_TOKEN=<токен сообщества>
//         VK_ADMIN_USER_ID=<твой user_id>
//  Без токена/user_id функция просто логирует в консоль и не бросает ошибку —
//  интеграции (оплата/поддержка/мониторинг) не должны падать из-за
//  отсутствующего VK, точно как с Telegram.
// =============================================================================
const { ProxyAgent } = require("undici");

const COMMUNITY_TOKEN = process.env.VK_COMMUNITY_TOKEN || "";
const ADMIN_USER_ID = process.env.VK_ADMIN_USER_ID || "";
const API_VERSION = process.env.VK_API_VERSION || "5.199";
// VK — российский сервис, прокси обычно не нужен, но на случай нестандартной
// сети сервера поддерживаем тот же механизм, что и в telegram.js.
const PROXY_URL =
  process.env.VK_PROXY_URL ||
  process.env.AI_HELPER_HTTP_PROXY ||
  process.env.HTTPS_PROXY ||
  process.env.HTTP_PROXY ||
  "";
const dispatcher = PROXY_URL ? new ProxyAgent(PROXY_URL) : undefined;

async function sendAdminAlert(message) {
  // Защита от «undefined» в VK-сообщениях: если текст не пришёл (например,
  // process.env.MSG не был передан в docker exec), НЕ отправляем мусор в VK.
  if (typeof message !== "string" || !String(message).trim()) {
    console.error("[vk] sendAdminAlert вызван без текста (message=" + JSON.stringify(message) + ") — пропускаем");
    return { ok: false, error: "пустое сообщение (undefined)" };
  }
  message = String(message);
  if (!COMMUNITY_TOKEN || !ADMIN_USER_ID) {
    console.warn("[vk] VK_COMMUNITY_TOKEN/VK_ADMIN_USER_ID не заданы — алерт НЕ отправлен:", message);
    return { ok: false, error: "VK не настроен" };
  }
  try {
    const params = new URLSearchParams({
      access_token: COMMUNITY_TOKEN,
      v: API_VERSION,
      user_id: ADMIN_USER_ID,
      message,
      // VK требует уникальный random_id на каждое сообщение — иначе может
      // молча схлопнуть повторные отправки как дубликат.
      random_id: String(Date.now() * 1000 + Math.floor(Math.random() * 1000)),
    });
    const resp = await fetch(`https://api.vk.com/method/messages.send?${params.toString()}`, {
      method: "POST",
      ...(dispatcher ? { dispatcher } : {}),
    });
    const data = await resp.json();
    if (data.error) {
      // VK возвращает 200 OK даже на бизнес-ошибки — реальная ошибка в data.error.
      console.error("[vk] API отказал:", data.error.error_msg || data.error.error_code);
      return { ok: false, error: data.error.error_msg || `VK error ${data.error.error_code}` };
    }
    return { ok: true, messageId: data.response };
  } catch (err) {
    // Алерт — побочный эффект. Сбой отправки не должен ронять основной
    // запрос (оплату/тикет поддержки/мониторинг) — поэтому только логируем.
    console.error("[vk] сеть недоступна:", err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = { sendAdminAlert };
