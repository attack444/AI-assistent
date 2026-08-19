// =============================================================================
//  ВХОД ЧЕРЕЗ VK (OAuth 2.0, authorization code flow).
//
//  По образцу github.js, но в отличие от GitHub здесь OAuth используется для
//  ВХОДА (login), а не для привязки токенов: пользователь ещё НЕ авторизован,
//  поэтому в state не зашит userId — это просто одноразовый случайный nonce
//  (защита от CSRF на колбэке), который VK вернёт нам вместе с code.
//
//  Поток:
//    1) login.ejs → GET /api/vk/auth-url → { url } → браузер на oauth.vk.com;
//    2) пользователь подтверждает доступ в VK;
//    3) VK редиректит браузер на /api/vk/callback?code=...&state=...;
//    4) сервер consumeState(state) (одноразово), exchangeCode(code) →
//       access_token + user_id (+ email, если выдано приложению),
//       затем users.get для имени/фото → find-or-create пользователя по vkId →
//       createSession → редирект в кабинет.
//
//  Graceful degradation: без VK_APP_ID + VK_CLIENT_SECRET + VK_REDIRECT_URI
//  oauthConfigured() = false, кнопка на странице входа не показывается,
//  контроллеры отвечают ошибкой без падения процесса.
// =============================================================================
const crypto = require("crypto");
const redis = require("./redis");
const config = require("./config");

const VK_AUTH = "https://oauth.vk.com/authorize";
const VK_TOKEN = "https://oauth.vk.com/access_token";
const VK_API = "https://api.vk.com/method";

const API_VERSION = process.env.VK_API_VERSION || "5.199";
// Scope "email" — VK вернёт адрес почты в ответе access_token, если он
// доступен и приложение запросило доступ (может отсутствовать — тогда
// email останется пустым, аккаунт войдёт по vkId).
const SCOPES = "email";

const REDIS_STATE = (state) => `vk:oauth:state:${state}`;
const STATE_TTL_SEC = 600; // колбэк OAuth должен прийти за 10 минут

function oauthConfigured() {
  return Boolean(config.vk && config.vk.appId && config.vk.clientSecret && config.vk.redirectUri);
}

// Ссылка на авторизацию VK. state — случайный одноразовый nonce (не привязан
// к пользователю — входим, а не привязываем аккаунт). Храним в Redis с TTL.
function authUrl() {
  const state = crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: config.vk.appId,
    redirect_uri: config.vk.redirectUri,
    response_type: "code",
    scope: SCOPES,
    v: API_VERSION,
    state,
    display: "page",
  });
  redis.set(REDIS_STATE(state), "1", "EX", STATE_TTL_SEC).catch(() => {});
  return `${VK_AUTH}?${params.toString()}`;
}

// Проверить и одноразово забрать state из OAuth-колбэка. Возвращает true,
// только если state был выдан нами и ещё не использован.
async function consumeState(state) {
  const key = REDIS_STATE(state);
  const ok = await redis.get(key);
  if (!ok) return false;
  await redis.del(key);
  return true;
}

// Обменять code на access_token. Возвращает { accessToken, userId, email }.
// email может быть пустым (приложение не получило доступ к почте).
async function exchangeCode(code) {
  const params = new URLSearchParams({
    client_id: config.vk.appId,
    client_secret: config.vk.clientSecret,
    redirect_uri: config.vk.redirectUri,
    code,
  });
  const res = await fetch(`${VK_TOKEN}?${params.toString()}`, { method: "POST" });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!data.access_token) {
    const err = new Error(data.error_description || data.error || `VK OAuth: ${res.status}`);
    err.status = 400;
    throw err;
  }
  return {
    accessToken: data.access_token,
    userId: String(data.user_id || ""),
    email: data.email || "",
  };
}

// Профиль пользователя VK по его access_token (users.get). Возвращает
// нормализованный объект { vkId, firstName, lastName, photo, screenName }.
async function getProfile(accessToken, userId) {
  const params = new URLSearchParams({
    user_ids: userId,
    fields: "first_name,last_name,photo_200,screen_name,sex,bdate",
    access_token: accessToken,
    v: API_VERSION,
  });
  const res = await fetch(`${VK_API}/users.get?${params.toString()}`, { method: "POST" });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  // VK возвращает 200 даже на бизнес-ошибки — реальная ошибка в data.error.
  if (data.error) {
    const err = new Error(data.error.error_msg || `VK API: ${data.error.error_code}`);
    err.status = 400;
    throw err;
  }
  const u = (Array.isArray(data.response) && data.response[0]) || {};
  return {
    vkId: String(u.id || ""),
    firstName: u.first_name || "",
    lastName: u.last_name || "",
    photo: u.photo_200 || "",
    screenName: u.screen_name || "",
  };
}

module.exports = { oauthConfigured, authUrl, consumeState, exchangeCode, getProfile };
