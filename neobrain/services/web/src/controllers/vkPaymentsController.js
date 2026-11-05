// =============================================================================
//  VK ПЛАТЁЖНЫЕ УВЕДОМЛЕНИЯ для игры «Океан 2048» (за голоса VK).
//
//  VK шлёт на URL (см. app.js: /api/payments/vk/notify) два типа уведомлений:
//    - get_item              — VK спрашивает цену/название товара перед показом окна.
//    - order_status_change   — VK сообщает об изменении статуса заказа
//                              (chargeable / refunded).
//  В тестовом режиме VK добавляет суффикс "_test" (get_item_test / order_status_change_test).
//
//  ЗАЩИЩЁННОЕ НАЧИСЛЕНИЕ (Путь 2): при chargeable сервер НЕ доверяет клиенту, а
//  пишет начисление в ОТДЕЛЬНЫЙ ключ VK Storage пользователя `ocean2048_grants`
//  через secure API (storage.get / storage.set с сервисным ключом приложения).
//  Клиент игры при запуске/после покупки читает этот ключ, прибавляет жемчуг к
//  doubloons и очищает его. Отдельный ключ исключает гонки с основным блобом
//  сохранения `ocean2048_save` (его пишет только клиент).
//
//  Товары (id совпадают с DONATE_PACKS в js/chest.js игры):
//    donate_small  = 10 голосов / 1000 жемчужин
//    donate_medium = 25 голосов / 3000 жемчужин
//    donate_large  = 60 голосов / 8000 жемчужин
//    donate_mega   = 130 голосов / 20000 жемчужин
//
//  Настройка (в .env):
//    VK_PAYMENTS_SECRET        — защищённый ключ приложения (кабинет VK → Платежи).
//    VK_SERVICE_ACCESS_KEY     — сервисный ключ доступа приложения (для secure API
//                                storage.get/storage.set по user_id).
//    VK_API_VERSION            — версия API VK (по умолчанию 5.199).
//    VK_PAYMENTS_SKIP_SIGNATURE=1 — ТОЛЬКО для первичной калибровки/отладки: не
//                                проверять подпись. В проде выключить!
//
//  Документация: https://dev.vk.com/ru/api/payments/notifications/vk
// =============================================================================
const crypto = require("crypto");
const config = require("../config");
const prisma = require("../db");

// ── Товары магазина (должны совпадать с DONATE_PACKS игры) ──────────────────
const ITEMS = {
  donate_small: { title: "Мешочек жемчуга", price: 10, pearls: 1000, icon: "🦪" },
  donate_medium: { title: "Сундук с жемчугом", price: 25, pearls: 3000, icon: "💰" },
  donate_large: { title: "Сокровища глубин", price: 60, pearls: 8000, icon: "👑" },
  donate_mega: { title: "Наследие Кракена", price: 130, pearls: 20000, icon: "🐙" },
};

// Ключ VK Storage, куда сервер пишет начисления (клиент читает и очищает).
const GRANTS_KEY = "ocean2048_grants";

function md5(str) {
  return crypto.createHash("md5").update(String(str), "utf8").digest("hex");
}

// ── Вызов secure API VK (storage.get / storage.set по user_id) ───────────────
// Используем тот же механизм fetch + undici ProxyAgent, что и в vk.js.
const { ProxyAgent } = require("undici");
const PROXY_URL =
  process.env.VK_PROXY_URL ||
  process.env.AI_HELPER_HTTP_PROXY ||
  process.env.HTTPS_PROXY ||
  process.env.HTTP_PROXY ||
  "";
const dispatcher = PROXY_URL ? new ProxyAgent(PROXY_URL) : undefined;

async function vkApi(method, params) {
  const accessToken = config.vkPayments.serviceAccessKey;
  const p = new URLSearchParams({
    access_token: accessToken,
    v: config.vkPayments.apiVersion,
    ...params,
  });
  const resp = await fetch(`https://api.vk.com/method/${method}?${p.toString()}`, {
    method: "POST",
    ...(dispatcher ? { dispatcher } : {}),
  });
  const data = await resp.json();
  if (data.error) {
    throw new Error(`VK ${method} error ${data.error.error_code}: ${data.error.error_msg}`);
  }
  return data.response;
}

// Прочитать текущие накопленные гранты пользователя.
async function readGrants(userId) {
  try {
    const res = await vkApi("storage.get", { key: GRANTS_KEY, user_id: userId });
    const raw = res && res.value;
    if (!raw) return { pearls: 0, orders: {} };
    const parsed = JSON.parse(raw);
    return {
      pearls: Number(parsed.pearls) || 0,
      orders: (parsed.orders && typeof parsed.orders === "object") ? parsed.orders : {},
    };
  } catch (err) {
    console.error("[vkpay] storage.get error:", err.message);
    return null; // сигнал ошибки чтения
  }
}

// Записать накопленные гранты пользователя.
async function writeGrants(userId, grants) {
  await vkApi("storage.set", {
    key: GRANTS_KEY,
    value: JSON.stringify({ ...grants, updatedAt: Date.now() }),
    user_id: userId,
  });
}

// ── Проверка подписи уведомления ─────────────────────────────────────────────
// Алгоритм строго по документации dev.vk.com («Подпись параметров»):
//   1. Взять ВСЕ параметры, кроме sig.
//   2. Отсортировать пары по ИМЕНИ параметра (ksort).
//   3. Склеить "ключ=значение" без разделителей.
//   4. Добавить в конец защищённый ключ приложения (secret).
//   5. MD5 полученной строки; сравнить с параметром sig.
// (Схема проверена на эталонном примере из документации — см.
//  _deploy/verify_signature_algorithm.cjs.)
function verifySignature(body) {
  if (config.vkPayments.skipSignature) {
    console.warn("[vkpay] ВНИМАНИЕ: проверка подписи ОТКЛЮЧЕНА (VK_PAYMENTS_SKIP_SIGNATURE=1). Только для отладки!");
    return true;
  }
  const secret = config.vkPayments.secret;
  if (!secret) {
    console.error("[vkpay] VK_PAYMENTS_SECRET не задан — не могу проверить подпись.");
    return false;
  }
  const incoming = String(body.signature || body.sig || "").toLowerCase();
  const skipKeys = new Set(["sig", "signature", "type"]);
  const pairs = Object.keys(body)
    .filter((k) => !skipKeys.has(k))
    .sort()
    .map((k) => {
      const v = body[k];
      return k + "=" + (v === undefined || v === null ? "" : String(v));
    })
    .join("");
  const base = pairs + secret;
  const expected = md5(base).toLowerCase();
  // Логируем для калибровки (без секрета).
  console.log("[vkpay] подпись: incoming=", incoming, "expected=", expected, "base(без секрета)=", pairs);
  return incoming === expected;
}

// ── Обработчики уведомлений ──────────────────────────────────────────────────

function handleGetItem(body) {
  // В уведомлении идентификатор товара приходит в параметре `item`
  // (item_id — внутренний id товара, сгенерированный VK).
  const key = String(body.item || body.item_id || "");
  const item = ITEMS[key];
  if (!item) {
    console.error("[vkpay] get_item: товар не найден", key);
    return { error: { error_code: 20, error_msg: "item not found", critical: true } };
  }
  return {
    response: {
      item_id: key,
      title: item.title,
      price: item.price,
      photo_url: "",
      // Кешируем карточку товара на стороне VK (ускоряет окно покупки).
      expiration: 3600,
    },
  };
}

async function handleOrderStatusChange(body) {
  const orderId = String(body.order_id || "");
  const status = String(body.status || "");
  // Получатель заказа: по документации совпадает с user_id (но может отличаться).
  const userId = String(body.receiver_id || body.user_id || "");
  const key = String(body.item || body.item_id || "");
  const item = ITEMS[key];

  console.log("[vkpay] order_status_change", { orderId, status, userId, itemKey: key });

  // По документации ответ — { response: { order_id, app_order_id } }.
  // app_order_id — уникальный идентификатор заказа в приложении (для отмены).
  const okResponse = {
    response: { order_id: Number(orderId) || 0, app_order_id: Number(orderId) || 0 },
  };

  if (status === "refunded" || status === "canceled") {
    // Возврат/отмена. В v1 не списываем уже выданный клиентский баланс (это
    // требует серверного баланса). Логируем для аудита.
    console.log("[vkpay] возврат/отмена заказа (v1: не списываем с клиентского баланса)", { orderId, status, userId });
    return okResponse;
  }

  if (status !== "chargeable") {
    console.log("[vkpay] неизвестный статус — подтверждаем без начисления", { orderId, status });
    return okResponse;
  }

  if (!item) {
    console.error("[vkpay] chargeable: товар не найден", key);
    return { error: { error_code: 20, error_msg: "item not found", critical: true } };
  }
  if (!orderId || !userId) {
    console.error("[vkpay] chargeable: нет order_id/user_id", { orderId, userId });
    return { error: { error_code: 1, error_msg: "bad order payload", critical: false } };
  }

  // Источник истины — серверный ledger, а не клиентский VK Storage.
  // Уникальный orderId делает повторный вебхук безопасным.
  try {
    await prisma.vkGrant.create({
      data: { vkUserId: userId, orderId, pearls: item.pearls },
    });
  } catch (e) {
    if (e && e.code === "P2002") {
      console.log("[vkpay] заказ уже в ledger — пропускаем дубль", { orderId });
      return okResponse;
    }
    console.error("[vkpay] не удалось записать VkGrant:", e.message);
    return { error: { error_code: 1, error_msg: "ledger unavailable", critical: false } };
  }

  // Legacy-канал отключён по умолчанию: иначе старый клиент мог бы забрать
  // те же жемчужины из VK Storage после того, как новый клиент списал их из
  // ledger. Включать только на время миграции очень старых сборок.
  if (process.env.VK_LEGACY_STORAGE === "1") {
    try {
      const grants = await readGrants(userId);
      if (grants) {
        grants.orders[orderId] = item.pearls;
        grants.pearls += item.pearls;
        await writeGrants(userId, grants);
      }
    } catch (e) {
      console.warn("[vkpay] legacy storage write failed:", e.message);
    }
  }

  console.log("[vkpay] начислено в ledger", { userId, orderId, pearls: item.pearls });
  return okResponse;
}

// ── Точка входа роута ────────────────────────────────────────────────────────
async function notify(req, res) {
  if (!config.isVkPaymentsConfigured()) {
    console.error("[vkpay] VK-платежи не настроены (нет VK_PAYMENTS_SECRET / VK_SERVICE_ACCESS_KEY)");
    return res.status(503).json({ error: { error_code: 1, error_msg: "not configured", critical: true } });
  }

  // VK шлёт form-urlencoded (express.urlencoded уже подключён в app.js).
  const body = req.body && Object.keys(req.body).length ? req.body : req.query;
  // Нормализуем тип: в тестовом режиме VK добавляет суффикс "_test".
  const type = String(body.notification_type || "").replace(/_test$/, "");

  // Логируем входящее уведомление (без секретов) для отладки/калибровки.
  console.log("[vkpay] уведомление", { type, raw_type: body.notification_type, ...body, signature: undefined, sig: undefined });

  if (!verifySignature(body)) {
    console.error("[vkpay] неверная подпись уведомления");
    return res.status(403).json({ error: { error_code: 10, error_msg: "bad signature", critical: true } });
  }

  let result;
  if (type === "get_item") {
    result = handleGetItem(body);
  } else if (type === "order_status_change") {
    result = await handleOrderStatusChange(body);
  } else {
    console.error("[vkpay] неизвестный notification_type", type);
    return res.status(400).json({ error: { error_code: 3, error_msg: "unknown notification_type", critical: true } });
  }

  if (result && result.error) {
    // VK ожидает HTTP 200 даже при бизнес-ошибке в теле (иначе будет ретраить
    // бесконечно). Возвращаем 200 с error в теле.
    return res.status(200).json(result);
  }
  return res.status(200).json(result);
}

module.exports = { notify, ITEMS, GRANTS_KEY, verifySignature, md5, readGrants, writeGrants };
