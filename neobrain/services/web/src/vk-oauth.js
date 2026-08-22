// =============================================================================
//  ВХОД ЧЕРЕЗ VK (VK ID OAuth 2.1, authorization code flow + PKCE).
//
//  Актуальный протокол по официальной документации VK ID (id.vk.com/oauth2):
//  authorize выполняет официальный виджет VK ID SDK прямо на странице входа
//  (см. views/neobrain/login.ejs + public/neobrain/js/auth.js), поэтому отдельный
//  серверный /api/vk/auth-url не нужен. Виджет в событии LOGIN_SUCCESS отдаёт
//  code + device_id + state, фронтенд добавляет PKCE code_verifier и шлёт всё на
//  POST /api/vk/token. Сервер обменивает код на токен через id.vk.com/oauth2/auth
//  и ставит SSO-сессию. Секреты (service_token / client_secret) в браузер не уходят.
//
//  Graceful degradation: без VK_APP_ID + VK_CLIENT_SECRET + VK_REDIRECT_URI
//  oauthConfigured() = false, виджет на странице входа не показывается.
// =============================================================================
const config = require("./config");

// --- VK ID (актуальный протокол, см. документацию id.vk.com/oauth2) ----------
// Вход переведён на VK ID: authorize выполняет виджет VK ID SDK, обмен кода на
// токен — POST id.vk.com/oauth2/auth. По документации для обмена ОБЯЗАТЕЛЕН
// параметр PKCE code_verifier (генерируем на фронтенде и передаём с code). Для
// конфиденциальных приложений дополнительно передаётся service_token (сервисный
// ключ); если он не задан — пробуем client_secret (совместимость с настройками).
const VKID_TOKEN = "https://id.vk.com/oauth2/auth";
// Эндпоинт профиля VK ID: POST id.vk.com/oauth2/user_info с client_id+access_token
// (по документации; дефолтный scope vkid.personal_info → { user: { user_id,
// first_name, last_name, ... } }). Вместо устаревшего api.vk.com/method/users.get.
const VKID_USER_INFO = "https://id.vk.com/oauth2/user_info";
// CDN официального VK ID SDK. Версия ЗАФИКСИРОВАНА на проверенную актуальную
// 2.6.8 (см. registry.npmjs.org/@vkid/sdk) — плавающий @latest может молча
// обновиться и сломать виджет.
const VKID_SDK_URL = "https://unpkg.com/@vkid/sdk@2.6.8/dist-sdk/umd/index.js";

function oauthConfigured() {
  return Boolean(config.vk && config.vk.appId && config.vk.clientSecret && config.vk.redirectUri);
}

// Публичные данные для фронтенда (виджет VK ID SDK): id приложения, redirect_uri
// и адрес SDK. Безопасно отдавать в шаблон — это публичные параметры приложения.
function getPublicConfig() {
  if (!config.vk || !config.vk.appId || !config.vk.redirectUri) return null;
  return {
    appId: config.vk.appId,
    redirectUri: config.vk.redirectUri,
    sdkUrl: VKID_SDK_URL,
  };
}

// Обменять authorization code (VK ID) на токены. Вызывается ТОЛЬКО на сервере:
// клиент присылает code + device_id + state + code_verifier (PKCE, сгенерирован
// на фронтенде и передан в code_challenge виджета), сервер делает POST
// id.vk.com/oauth2/auth. Секреты (service_token / client_secret) в браузер не уходят.
// Формат запроса и ответа — по официальной документации VK ID:
//   POST id.vk.com/oauth2/auth
//   grant_type=authorization_code&code_verifier=...&redirect_uri=...&code=...
//   &client_id=...&device_id=...&state=...
//   -> { access_token, refresh_token, id_token, user_id, expires_in, state, scope }
async function exchangeVkIdCode({ code, device_id, state, code_verifier }) {
  if (!code || !device_id || !state || !code_verifier) {
    const err = new Error(
      "VK ID: не хватает параметров обмена (code, device_id, state, code_verifier)"
    );
    err.status = 400;
    throw err;
  }
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code_verifier, // обязателен для обмена кода на токен (PKCE)
    redirect_uri: config.vk.redirectUri,
    code,
    client_id: config.vk.appId,
    device_id,
    state,
  });
  // Конфиденциальное приложение (по документации — service_token). Если сервисный
  // ключ не задан, пробуем client_secret из старой настройки — VK примет либо
  // то, либо другое в зависимости от типа приложения.
  if (config.vk.serviceToken) params.set("service_token", config.vk.serviceToken);
  else if (config.vk.clientSecret) params.set("client_secret", config.vk.clientSecret);

  const res = await fetch(VKID_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!data.access_token || !data.user_id) {
    const err = new Error(
      data.error_description || data.error || `VK ID exchange: HTTP ${res.status}`
    );
    err.status = 400;
    throw err;
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || "",
    userId: String(data.user_id || ""),
    email: data.email || "",
  };
}

// Профиль пользователя VK ID по его access_token (POST id.vk.com/oauth2/user_info,
// по документации; дефолтный scope vkid.personal_info). Возвращает нормализованный
// объект { vkId, firstName, lastName, photo, screenName }.
async function getProfile(accessToken, _userId) {
  const params = new URLSearchParams({
    client_id: config.vk.appId,
    access_token: accessToken,
  });
  const res = await fetch(VKID_USER_INFO, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  const u = (data && data.user) || {};
  return {
    vkId: String(u.user_id || ""),
    firstName: u.first_name || "",
    lastName: u.last_name || "",
    photo: u.avatar || u.photo || "",
    screenName: u.screen_name || "",
  };
}

module.exports = { oauthConfigured, exchangeVkIdCode, getProfile, getPublicConfig };
