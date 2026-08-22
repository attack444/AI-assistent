// Вход и регистрация. При успехе — редирект в кабинет.
document.getElementById("loginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const res = await nbFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: f.email.value, password: f.password.value }),
  });
  const data = await res.json();
  document.getElementById("loginMsg").textContent = res.ok ? "Готово!" : data.error;
  if (res.ok) {
    tmrGoal("login");
    // Небольшая пауза, чтобы пиксель успел отправить beacon перед редиректом.
    setTimeout(() => { location.href = "/neobrain/cabinet"; }, 400);
  }
});

document.getElementById("registerForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const res = await nbFetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email: f.email.value,
      password: f.password.value,
      displayName: f.displayName.value || undefined,
    }),
  });
  const data = await res.json();
  document.getElementById("regMsg").textContent = res.ok ? "Аккаунт создан!" : (data.error || JSON.stringify(data.details));
  if (res.ok) {
    tmrGoal("register");
    setTimeout(() => { location.href = "/neobrain/cabinet"; }, 400);
  }
});

// =============================================================================
//  Вход через VK (VK ID SDK, виджет OAuthList).
//  Контейнер #vkIdContainer рендерится сервером только если VK настроен
//  (см. login.ejs; публичные appId/redirectUri/sdkUrl — в data-атрибутах).
//
//  Поток по документации VK ID:
//    1) грузим VK ID SDK с CDN (unpkg.com/@vkid/sdk@2.6.8 — сервер отдаёт
//       зафиксированную актуальную версию в data-sdk-url);
//    2) генерируем PKCE-пару: code_verifier (43+ симв.) → code_challenge (S256);
//    3) VKID.Config.init({ codeChallenge }) — из исходников SDK: если передать
//       свой codeChallenge, SDK использует ИМЕННО его (s || tN(t.codeVerifier)),
//       поэтому PKCE контролируем мы, а не приватный генератор SDK;
//    4) VKID.OAuthList.render — кнопка «Войти через VK ID»;
//    5) LOGIN_SUCCESS → payload { code, device_id, state, ... } — шлём на
//       /api/vk/token (сервер с секретом делает POST id.vk.com/oauth2/auth),
//       передавая code_verifier, который держали на фронтенде.
//  Секрет (service_token / client_secret) в браузер не попадает.
// =============================================================================
(function initVkId() {
  const container = document.getElementById("vkIdContainer");
  if (!container) return;
  const msg = document.getElementById("vkMsg");
  const appId = container.dataset.appId;
  const redirectUri = container.dataset.redirectUri;
  const sdkUrl = container.dataset.sdkUrl;

  // PKCE: code_verifier → code_challenge (S256, base64url) — по RFC 7636.
  function b64url(buf) {
    const b = window.btoa(String.fromCharCode(...new Uint8Array(buf)));
    return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function pkceVerifier() {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~";
    const arr = new Uint8Array(64);
    crypto.getRandomValues(arr);
    return Array.from(arr, (x) => chars[x % chars.length]).join("");
  }
  async function pkceChallenge(verifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return b64url(digest);
  }

  const loadSdk = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = sdkUrl;
    s.onload = resolve;
    s.onerror = () => reject(new Error("не удалось загрузить VK ID SDK"));
    document.head.appendChild(s);
  });

  loadSdk
    .then(async () => {
      const VKID = window.VKIDSDK;
      if (!VKID) throw new Error("VK ID SDK не загружен");
      const verifier = pkceVerifier();
      const challenge = await pkceChallenge(verifier);

      VKID.Config.init({
        app: Number(appId),
        redirectUrl: redirectUri,
        responseMode: VKID.ConfigResponseMode.Callback, // код придёт в LOGIN_SUCCESS
        source: VKID.ConfigSource.LOWCODE,
        scope: "", // минимальный набор прав по умолчанию (vkid.personal_info)
        codeChallenge: challenge, // наш PKCE — SDK использует его вместо своего
      });

      const oAuth = new VKID.OAuthList();
      oAuth
        .render({ container, oauthList: ["vkid"] })
        .on(VKID.WidgetEvents.ERROR, (e) => {
          if (msg) msg.textContent = "Ошибка виджета VK ID: " + (e?.message || "неизвестная");
        })
        .on(VKID.OAuthListInternalEvents.LOGIN_SUCCESS, async (payload) => {
          // payload: { code, device_id, state, expires_in, ext_id, ... }
          if (!payload || !payload.code || !payload.device_id || !payload.state) {
            if (msg) msg.textContent = "VK не вернул код авторизации. Попробуйте ещё раз.";
            return;
          }
          if (msg) msg.textContent = "Входим…";
          try {
            // Сервер обменяет code+code_verifier на токен (POST id.vk.com/oauth2/auth)
            // и поставит SSO-сессию. Наша PKCE-пара: verifier здесь, challenge — в SDK.
            const res = await nbFetch("/api/vk/token", {
              method: "POST",
              body: JSON.stringify({
                code: payload.code,
                device_id: payload.device_id,
                state: payload.state,
                code_verifier: verifier,
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "не удалось войти через VK");
            tmrGoal("login");
            setTimeout(() => { location.href = "/neobrain/cabinet?vk=1"; }, 400);
          } catch (e) {
            if (msg) msg.textContent = "Не удалось войти через VK: " + e.message;
          }
        });
    })
    .catch((e) => {
      if (msg) msg.textContent = "Не удалось настроить вход через VK: " + e.message;
    });
})();


// =============================================================================
//  Вход через Яндекс ID (OAuth 2.0): кнопка на странице входа.
//  Жмём → просим у сервера ссылку на oauth.yandex.ru (/api/yandex/auth-url)
//  → полный переход на Яндекс. Оттуда Яндекс редиректит обратно на
//  /api/yandex/callback, сервер сам ставит сессию и ведёт в кабинет.
//  Кнопка рендерится сервером только если OAuth Яндекса настроен (login.ejs).
// =============================================================================
document.getElementById("yandexLoginBtn")?.addEventListener("click", async () => {
  const btn = document.getElementById("yandexLoginBtn");
  const msg = document.getElementById("yandexMsg");
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Переходим к Яндексу…";
  try {
    const res = await nbFetch("/api/yandex/auth-url");
    const data = await res.json();
    if (!res.ok || !data.url) throw new Error(data.error || "вход через Яндекс не настроен");
    // Полный уход со страницы — назад вернёмся уже залогиненными в кабинет.
    location.href = data.url;
  } catch (e) {
    if (btn) btn.disabled = false;
    if (msg) msg.textContent = "Не удалось начать вход через Яндекс: " + e.message;
  }
});

// Яндекс-колбэк вернул нас сюда с ошибкой (?yandex=error) — подсказываем
// пользователю, как войти, вместо молчаливой пустой страницы.
(function showYandexError() {
  const p = new URLSearchParams(location.search);
  if (p.get("yandex") !== "error") return;
  const msg = document.getElementById("yandexMsg") || document.getElementById("loginMsg");
  if (msg) msg.textContent = "Не удалось войти через Яндекс. Попробуйте ещё раз или используйте email и пароль.";
})();
