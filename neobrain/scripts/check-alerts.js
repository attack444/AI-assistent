// =============================================================================
//  ПРОВЕРКА КАНАЛОВ АДМИН-АЛЕРТОВ (Telegram + VK, см. services/web/src/notify.js).
//  Отвечает на вопрос "ключи реально рабочие?" — а не "переменная не пустая":
//  каждый канал пингуется его собственным read-only методом API тем же
//  токеном и через тот же прокси, что использует боевой код.
//
//  ЗАПУСК:
//    node scripts/check-alerts.js           # только пинг, ничего не шлём
//    node scripts/check-alerts.js --send    # плюс реальный тестовый алерт
//    docker exec neobrain-web node scripts/check-alerts.js   # на проде
//
//  Код возврата: 0 — хотя бы один канал доставит алерт, 1 — не доставит никто
//  (notify.js считает алерт успешным, если сработал любой канал).
// =============================================================================
const fs = require("fs");
const path = require("path");

// В образе web-сервиса код лежит плоско (/app/src + /app/scripts), в монорепо —
// в services/web/src. Поддерживаем обе раскладки, чтобы один и тот же скрипт
// работал и локально, и через docker exec в проде.
const srcDir = [path.join(__dirname, "../services/web/src"), path.join(__dirname, "../src")].find(
  (dir) => fs.existsSync(path.join(dir, "notify.js"))
);
if (!srcDir) {
  console.error("✗ не нашёл notify.js — запускай из корня neobrain/ или из /app в контейнере");
  process.exit(1);
}

// Прокси берём ровно теми же переменными, что telegram.js/vk.js, иначе пинг
// проверял бы не тот сетевой путь, которым реально уходят алерты.
function dispatcherFor(channelProxyVar) {
  const url =
    process.env[channelProxyVar] ||
    process.env.AI_HELPER_HTTP_PROXY ||
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    "";
  if (!url) return { dispatcher: undefined, proxy: "" };
  const { ProxyAgent } = require(require.resolve("undici", { paths: [srcDir] }));
  return { dispatcher: new ProxyAgent(url), proxy: url.replace(/\/\/[^@]*@/, "//***@") };
}

async function pingTelegram() {
  const token = process.env.TELEGRAM_BOT_TOKEN || "";
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID || "";
  if (!token || !chatId) {
    return { configured: false, error: "TELEGRAM_BOT_TOKEN/TELEGRAM_ADMIN_CHAT_ID не заданы" };
  }
  const { dispatcher, proxy } = dispatcherFor("TELEGRAM_PROXY_URL");
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      ...(dispatcher ? { dispatcher } : {}),
    });
    const data = await resp.json();
    if (!data.ok) return { configured: true, ok: false, proxy, error: data.description || `HTTP ${resp.status}` };
    return { configured: true, ok: true, proxy, account: `@${data.result.username}` };
  } catch (err) {
    // Обычный случай на этом VPS: DNS резолвится, TCP до api.telegram.org не
    // проходит. Это сеть, а не токен — так и пишем, чтобы не искать баг в коде.
    return { configured: true, ok: false, proxy, error: `сеть недоступна (${err.message})` };
  }
}

async function pingVk() {
  const token = process.env.VK_COMMUNITY_TOKEN || "";
  const userId = process.env.VK_ADMIN_USER_ID || "";
  if (!token || !userId) {
    return { configured: false, error: "VK_COMMUNITY_TOKEN/VK_ADMIN_USER_ID не заданы" };
  }
  const version = process.env.VK_API_VERSION || "5.199";
  const { dispatcher, proxy } = dispatcherFor("VK_PROXY_URL");
  try {
    // groups.getById проверяет и токен, и что он именно от сообщества;
    // getTokenPermissions — что у ключа есть право "messages", без которого
    // messages.send отвалится уже в момент реального алерта.
    const [groupResp, permResp] = await Promise.all([
      fetch(`https://api.vk.com/method/groups.getById?access_token=${token}&v=${version}`, {
        ...(dispatcher ? { dispatcher } : {}),
      }),
      fetch(`https://api.vk.com/method/groups.getTokenPermissions?access_token=${token}&v=${version}`, {
        ...(dispatcher ? { dispatcher } : {}),
      }),
    ]);
    const group = await groupResp.json();
    const perm = await permResp.json();
    // VK отвечает 200 OK даже на ошибку — смотреть надо в data.error.
    if (group.error) return { configured: true, ok: false, proxy, error: group.error.error_msg };
    const permissions = (perm.response?.permissions || []).map((p) => p.name);
    const canMessage = permissions.includes("messages");
    return {
      configured: true,
      ok: canMessage,
      proxy,
      account: group.response?.groups?.[0]?.screen_name,
      permissions,
      error: canMessage ? undefined : "у токена нет права \"messages\" — messages.send откажет",
    };
  } catch (err) {
    return { configured: true, ok: false, proxy, error: `сеть недоступна (${err.message})` };
  }
}

function report(name, r) {
  if (!r.configured) {
    console.log(`○ ${name}: не настроен — ${r.error}`);
    return false;
  }
  const via = r.proxy ? ` через прокси ${r.proxy}` : "";
  if (!r.ok) {
    console.log(`✗ ${name}: ключи заданы, но канал не работает${via} — ${r.error}`);
    return false;
  }
  const perms = r.permissions ? `, права: ${r.permissions.join(", ")}` : "";
  console.log(`✓ ${name}: ключи рабочие${via} (${r.account}${perms})`);
  return true;
}

(async () => {
  const send = process.argv.includes("--send");
  const [telegram, vk] = await Promise.all([pingTelegram(), pingVk()]);
  const telegramOk = report("Telegram", telegram);
  const vkOk = report("VK", vk);

  if (send) {
    console.log("\nОтправляю реальный тестовый алерт через notify.js…");
    const notify = require(path.join(srcDir, "notify"));
    const result = await notify.sendAdminAlert(
      `[neobrain] Проверка каналов алертов (scripts/check-alerts.js) — ${new Date().toISOString()}`
    );
    console.log("Результат:", JSON.stringify(result));
    process.exit(result.ok ? 0 : 1);
  }

  if (!telegramOk && !vkOk) {
    console.error("\n✗ Ни один канал не доставит алерт — админ не узнает об оплате/тикете/сбое.");
    process.exit(1);
  }
  console.log(`\nАлерты доставит: ${[telegramOk && "Telegram", vkOk && "VK"].filter(Boolean).join(" + ")}`);
  console.log("Добавь --send, чтобы отправить реальное тестовое сообщение.");
})().catch((e) => {
  console.error("✗ провал проверки:", e.message);
  process.exit(1);
});
