// =============================================================================
//  ВХОД ЧЕРЕЗ ЯНДЕКС ID (OAuth 2.0, authorization code flow).
//
//  По образцу vk-oauth.js. OAuth используется для ВХОДА (login), пользователь
//  ещё НЕ авторизован, поэтому в state не зашит userId — это одноразовый
//  случайный nonce (защита от CSRF на колбэке), который Яндекс вернёт нам
//  вместе с code.
//
//  Поток:
//    1) login.ejs → GET /api/yandex/auth-url → { url } → браузер на oauth.yandex.ru;
//    2) пользователь входит в Яндексе;
//    3) Яндекс редиректит браузер на /api/yandex/callback?code=...&state=...;
//    4) сервер consumeState(state) (одноразово), exchangeCode(code) →
//       access_token (обмен на token endpoint), затем
//       GET https://login.yandex.ru/info?format=json с
//       Authorization: OAuth <token> → id/login/display_name/default_email →
//       find-or-create пользователя по yandexId → createSession → редирект
//       в кабинет.
//
//  ВАЖНО. У Яндекса в /info НЕТ флага подтверждения email (в отличие от Google
//  email_verified), поэтому привязываться по email нельзя (риск захвата чужого
//  аккаунта). Привязка идёт по ЧИСЛОВОМУ yandexId (поле "id" из /info) — это
//  уникальный и неизменный идентификатор пользователя Яндекса, ровно как vkId
//  у VK. Для него введена отдельная колонка User.yandexId (миграция
//  yandex_oauth). default_email (доступен со scope login:email) мы сохраняем,
//  но только как справочное поле нового пользователя, не для входа.
//
//  Graceful degradation: без YANDEX_CLIENT_ID + YANDEX_CLIENT_SECRET +
//  YANDEX_REDIRECT_URI oauthConfigured() = false, кнопка на странице входа не
//  показывается, контроллеры отвечают ошибкой без падения процесса.
// =============================================================================
const crypto = require("crypto");
const redis = require("./redis");
const config = require("./config");

const YANDEX_AUTH = "https://oauth.yandex.ru/authorize";
const YANDEX_TOKEN = "https://oauth.yandex.ru/token";
const YANDEX_INFO = "https://login.yandex.ru/info?format=json";

// scope "login:email login:info" — login:email даёт default_email (справочно),
// login:info — имя/логин для displayName нового пользователя.
const SCOPES = "login:email login:info";

const REDIS_STATE = (state) => `yandex:oauth:state:${state}`;
const STATE_TTL_SEC = 600; // колбэк OAuth должен прийти за 10 минут

function oauthConfigured() {
  return Boolean(
    config.yandex && config.yandex.clientId && config.yandex.clientSecret && config.yandex.redirectUri
  );
}

// Публичная конфигурация для страницы входа (по образцу vk-oauth.getPublicConfig):
// только то, что можно отдавать в браузер. clientSecret на клиент не попадает.
function getPublicConfig() {
  if (!oauthConfigured()) return null;
  return {
    clientId: config.yandex.clientId,
    redirectUri: config.yandex.redirectUri,
  };
}

// Ссылка на авторизацию Яндекса. state — случайный одноразовый nonce (не
// привязан к пользователю — входим, а не привязываем аккаунт). Храним в Redis
// с TTL. force_confirm=yes — всегда показываем подтверждение доступа, чтобы
// вход был предсказуемым.
function authUrl() {
  const state = crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.yandex.clientId,
    redirect_uri: config.yandex.redirectUri,
    scope: SCOPES,
    state,
    force_confirm: "yes",
  });
  redis.set(REDIS_STATE(state), "1", "EX", STATE_TTL_SEC).catch(() => {});
  return `${YANDEX_AUTH}?${params.toString()}`;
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

// Обменять code на access_token. Яндекс принимает только form-urlencoded
// тело (не JSON); redirect_uri при обмене НЕ нужен (в отличие от многих
// провайдеров). Возвращает { accessToken }.
async function exchangeCode(code) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: config.yandex.clientId,
    client_secret: config.yandex.clientSecret,
  });
  const res = await fetch(YANDEX_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || !data.access_token) {
    const err = new Error(data.error_description || data.error || `Яндекс OAuth: ${res.status}`);
    err.status = 400;
    throw err;
  }
  return { accessToken: data.access_token };
}

// Профиль пользователя Яндекса по его access_token (GET /info). Возвращает
// нормализованный объект { yandexId, login, name, email }.
// yandexId = String(id) — числовой и неизменный идентификатор Яндекса,
// используется для find-or-create (вход/привязка аккаунта).
async function getProfile(accessToken) {
  const res = await fetch(YANDEX_INFO, {
    headers: { Authorization: `OAuth ${accessToken}` },
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || !data.id) {
    const err = new Error(data.error_description || data.error || `Яндекс /info: ${res.status}`);
    err.status = 400;
    throw err;
  }
  // display_name может отсутствовать — собираем из first_name + last_name.
  const first = String(data.first_name || "").trim();
  const last = String(data.last_name || "").trim();
  const name =
    String(data.display_name || "").trim() ||
    [first, last].filter(Boolean).join(" ").trim() ||
    String(data.login || "");
  return {
    yandexId: String(data.id || ""),
    login: String(data.login || ""),
    name,
    email: String(data.default_email || "").toLowerCase(),
  };
}

module.exports = { oauthConfigured, getPublicConfig, authUrl, consumeState, exchangeCode, getProfile };
