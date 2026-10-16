// =============================================================================
//  ВХОД ЧЕРЕЗ ЯНДЕКС ID для ИГРОВОГО КОНТУРА 5mb2 (authorization code flow).
//
//  Отличие от yandex-oauth.js (клиенты neobrain):
//   - clientId/clientSecret — те же (то же приложение в oauth.yandex.ru),
//     но redirectUri свой: YANDEX_GAME_REDIRECT_URI = .../games/oauth/yandex/callback;
//   - state хранится под префиксом gyandex:, чтобы не пересекаться с neobrain;
//   - на успешный вход сажает сессию через middleware/authGame (GameUser),
//     а не middleware/auth.
//
//  Поток:
//    1) /games/login → GET /games-api/auth/yandex/auth-url → { url } →
//       браузер уходит на oauth.yandex.ru;
//    2) пользователь входит;
//    3) Яндекс редиректит на /games/oauth/yandex/callback?code=...&state=...;
//    4) сервер меняет code на access_token, читает профиль, находит/создаёт
//       GameUser по yandexId, ставит игровую сессию и ведёт в /games/cabinet.
//
//  Привязка по yandexId (как у neobrain): у Яндекса в /info НЕТ флага
//  email_verified, поэтому входить по email нельзя — захват аккаунта.
// =============================================================================
const crypto = require("crypto");
const redis = require("./redis");
const config = require("./config");

const YANDEX_AUTH  = "https://oauth.yandex.ru/authorize";
const YANDEX_TOKEN = "https://oauth.yandex.ru/token";
const YANDEX_INFO  = "https://login.yandex.ru/info?format=json";

const SCOPES = "login:email login:info";

// Префикс gyandex (game yandex) — не пересекается с neobrain-ключом yandex:oauth:state:.
const REDIS_STATE = (state) => `gyandex:oauth:state:${state}`;
const STATE_TTL_SEC = 600;

// redirectUri для игрового контура — свой. clientId/clientSecret — общие.
const gameRedirectUri = () => process.env.YANDEX_GAME_REDIRECT_URI || "";

function oauthConfigured() {
  return Boolean(
    config.yandex && config.yandex.clientId && config.yandex.clientSecret && gameRedirectUri()
  );
}

// Публичная конфигурация для страницы входа (что можно отдать в браузер).
function getPublicConfig() {
  if (!oauthConfigured()) return null;
  return {
    clientId: config.yandex.clientId,
    redirectUri: gameRedirectUri(),
  };
}

// Ссылка на авторизацию Яндекса. state — случайный одноразовый nonce.
function authUrl() {
  const state = crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.yandex.clientId,
    redirect_uri: gameRedirectUri(),
    scope: SCOPES,
    state,
    force_confirm: "yes",
  });
  redis.set(REDIS_STATE(state), "1", "EX", STATE_TTL_SEC).catch(() => {});
  return `${YANDEX_AUTH}?${params.toString()}`;
}

// Одноразово проверить state из колбэка.
async function consumeState(state) {
  const key = REDIS_STATE(state);
  const ok = await redis.get(key);
  if (!ok) return false;
  await redis.del(key);
  return true;
}

// Обмен code на access_token. form-urlencoded (Яндекс не принимает JSON),
// redirect_uri при обмене не нужен.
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
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok || !data.access_token) {
    const err = new Error(data.error_description || data.error || `Яндекс OAuth: ${res.status}`);
    err.status = 400;
    throw err;
  }
  return { accessToken: data.access_token };
}

// Профиль пользователя Яндекса по access_token.
async function getProfile(accessToken) {
  const res = await fetch(YANDEX_INFO, {
    headers: { Authorization: `OAuth ${accessToken}` },
  });
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok || !data.id) {
    const err = new Error(data.error_description || data.error || `Яндекс /info: ${res.status}`);
    err.status = 400;
    throw err;
  }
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
