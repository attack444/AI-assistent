// =============================================================================
//  TELEGRAM-УВЕДОМЛЕНИЯ АДМИНУ.
//  Прямой fetch к Bot API — без telegraf: нужна ровно одна операция
//  (отправить сообщение), тащить целый SDK под это не нужно (тот же подход,
//  что у providers/deepseek.js и claude.js — raw fetch, без лишних зависимостей).
//
//  Настройка: добавь в .env (или секреты Cursor Dashboard)
//    TELEGRAM_BOT_TOKEN=<токен от @BotFather>
//    TELEGRAM_ADMIN_CHAT_ID=<твой chat_id, узнать у @userinfobot>
//  Без токена/chat_id функция просто логирует в консоль и не бросает
//  ошибку — интеграции (оплата/поддержка/мониторинг) не должны падать
//  из-за отсутствующего Telegram.
//
//  Прокси: api.telegram.org недоступен с некоторых российских VPS напрямую
//  (сеть блокирует, DNS резолвится, но TCP-подключение не проходит — не
//  баг кода, проверяется `curl https://api.telegram.org`). fetch() в Node
//  НЕ читает HTTPS_PROXY/HTTP_PROXY автоматически (в отличие от Python
//  urllib, который используется в vps_monitor.py и уже работает через
//  прокси без правок) — поэтому подключаем прокси явно через undici.
//  Заведи TELEGRAM_PROXY_URL (или общий AI_HELPER_HTTP_PROXY/HTTPS_PROXY)
//  в .env вида http://user:pass@host:port или socks5://host:port.
// =============================================================================
const { ProxyAgent } = require("undici");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID || "";
const PROXY_URL =
  process.env.TELEGRAM_PROXY_URL ||
  process.env.AI_HELPER_HTTP_PROXY ||
  process.env.HTTPS_PROXY ||
  process.env.HTTP_PROXY ||
  "";
const dispatcher = PROXY_URL ? new ProxyAgent(PROXY_URL) : undefined;

async function sendAdminAlert(message) {
  if (!BOT_TOKEN || !ADMIN_CHAT_ID) {
    console.warn("[telegram] TELEGRAM_BOT_TOKEN/TELEGRAM_ADMIN_CHAT_ID не заданы — алерт НЕ отправлен:", message);
    return { ok: false, error: "Telegram не настроен" };
  }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: ADMIN_CHAT_ID,
        text: message,
        parse_mode: "HTML",
      }),
      ...(dispatcher ? { dispatcher } : {}),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      console.error("[telegram] Bot API отказал:", data.description || resp.status);
      return { ok: false, error: data.description || `HTTP ${resp.status}` };
    }
    return { ok: true };
  } catch (err) {
    // Алерт — это побочный эффект. Сбой отправки НЕ должен ронять основной
    // запрос (оплату/тикет поддержки/мониторинг) — поэтому только логируем.
    console.error("[telegram] сеть недоступна:", err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = { sendAdminAlert };
