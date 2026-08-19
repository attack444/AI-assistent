// =============================================================================
//  VK MINI APPS: проверка launch params (подпись) и безопасный вход.
//
//  VK открывает наше приложение в iframe внутри vk.com (app<id>) и передаёт
//  в URL launch params: vk_user_id, vk_app_id, vk_ts, vk_are_notifications_enabled
//  и sign — MD5-подпись от остальных параметров, вычисленная с секретом
//  приложения (VK_APP_SECRET). Без проверки подписи любой мог бы подделать
//  vk_user_id и «войти» чужим аккаунтом, поэтому sign проверяем ОБЯЗАТЕЛЬНО.
//
//  Алгоритм подписи (официальный):
//    1) взять все параметры, кроме sign;
//    2) отсортировать по ключу (по алфавиту);
//    3) склеить "key=value&key2=value2";
//    4) md5(полученная строка + app_secret) — и сравнить с sign (hex, lower).
//
//  Graceful degradation: без VK_APP_SECRET miniAppsConfigured() = false,
//  страница /neobrain/vk-app показывает «не настроено» и не падает.
// =============================================================================
const crypto = require("crypto");
const config = require("./config");

function miniAppsConfigured() {
  return Boolean(config.vk && config.vk.appSecret);
}

// Разобрать query-строку в объект (декодируем значения как URLSearchParams).
function parseLaunchParams(queryString) {
  const out = {};
  const raw = String(queryString || "").replace(/^\?/, "");
  if (!raw) return out;
  new URLSearchParams(raw).forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

// Проверить MD5-подпись launch params. Возвращает true/false.
function verifyLaunchParams(params) {
  if (!miniAppsConfigured() || !params || typeof params !== "object") return false;
  if (typeof params.sign !== "string" || !params.sign) return false;
  const sign = params.sign;
  const keys = Object.keys(params)
    .filter((k) => k !== "sign")
    .sort();
  // Значения берём декодированными (как их отдаёт parseLaunchParams) — ровно
  // так же считал подпись VK. Перекодировать НЕЛЬЗЯ, иначе спецсимволы в
  // значениях разъедутся и подпись никогда не сойдётся.
  const checkString = keys.map((k) => `${k}=${params[k]}`).join("&");
  const expected = crypto.createHash("md5").update(checkString + config.vk.appSecret).digest("hex");
  return expected === sign.toLowerCase();
}

module.exports = { miniAppsConfigured, parseLaunchParams, verifyLaunchParams };
