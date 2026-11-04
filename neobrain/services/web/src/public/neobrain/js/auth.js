// Вход и регистрация. При успехе — редирект в кабинет.
// setMsg: показывает текст в элементе сообщения и красит его в цвет статуса
// (красный — ошибка, зелёный — успех; CSS .msg.error/.msg.ok в style.css).
function setMsg(el, text, kind) {
  if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("error", kind === "error");
  el.classList.toggle("ok", kind === "ok");
}

let pending2faChallenge = "";

// OAuth-вход для аккаунта с 2FA не создаёт сессию: возвращаем на форму
// с пояснением, что нужен пароль + код.
if (new URLSearchParams(location.search).get("twofa") === "1") {
  const el = document.getElementById("loginMsg");
  if (el) setMsg(el, "Для аккаунта включена 2FA. Войдите по email и паролю, затем введите код.", null);
}

function loginRedirect() {
  tmrGoal("login");
  // Возврат туда, откуда пришли (?next=), но только на внутренние
  // /neobrain/* — защита от open redirect. Иначе — в кабинет.
  const nextRaw = new URLSearchParams(location.search).get("next") || "";
  const next = /^\/neobrain\/[a-z0-9/_.-]*$/i.test(nextRaw) && !nextRaw.startsWith("//")
    ? nextRaw : "/neobrain/dashboard";
  // Небольшая пауза, чтобы пиксель успел отправить beacon перед редиректом.
  setTimeout(() => { location.href = next; }, 400);
}

document.getElementById("loginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = document.getElementById("loginMsg");
  const twoFaBox = document.getElementById("login2fa");
  const twoFaCode = document.getElementById("login2faCode");
  setMsg(msg, "", null);
  try {
    // Второй шаг: пароль уже проверен, отправляем challenge + код.
    if (pending2faChallenge) {
      const res = await nbFetch("/api/auth/login/2fa", {
        method: "POST",
        body: JSON.stringify({ challenge: pending2faChallenge, code: twoFaCode?.value || "" }),
      });
      let data = {};
      try { data = await res.json(); } catch (_) { /* пустой ответ */ }
      if (!res.ok) {
        setMsg(msg, data.error || "Неверный код. Попробуйте ещё раз.", "error");
        return;
      }
      pending2faChallenge = "";
      setMsg(msg, "Готово!", "ok");
      loginRedirect();
      return;
    }

    const res = await nbFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: f.email.value, password: f.password.value }),
    });
    let data = {};
    try { data = await res.json(); } catch (_) { /* пустой ответ — покажем статус */ }
    if (!res.ok) {
      setMsg(msg, data.error || "Не удалось войти. Попробуйте ещё раз.", "error");
      return;
    }
    if (data.twoFactorRequired) {
      pending2faChallenge = data.challenge || "";
      if (twoFaBox) twoFaBox.hidden = false;
      if (twoFaCode) {
        twoFaCode.value = "";
        twoFaCode.focus();
      }
      setMsg(msg, "Введите код из приложения-аутентификатора.", null);
      return;
    }
    setMsg(msg, "Готово!", "ok");
    loginRedirect();
  } catch (err) {
    // Сетевая ошибка / сервер недоступен: раньше тут падало в консоль без
    // сообщения пользователю — форма просто «молчала».
    setMsg(msg, "Сервер недоступен. Проверьте соединение и попробуйте ещё раз.", "error");
  }
});

document.getElementById("registerForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  // Реф-код пригласившего (§4.3): берём из скрытого поля формы (его подставил
  // сервер из ?ref= / куки nb_ref) либо напрямую из ?ref= в адресной строке.
  const ref =
    (f.ref && f.ref.value) ||
    new URLSearchParams(location.search).get("ref") ||
    undefined;
  const msg = document.getElementById("regMsg");
  setMsg(msg, "", null);
  try {
    const res = await nbFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: f.email.value,
        password: f.password.value,
        displayName: f.displayName.value || undefined,
        ref,
        consent: f.consent && f.consent.checked,
      }),
    });
    let data = {};
    try { data = await res.json(); } catch (_) { /* пустой ответ — покажем статус */ }
    if (!res.ok) {
      setMsg(msg, data.error || JSON.stringify(data.details) || "Не удалось создать аккаунт.", "error");
      return;
    }
    setMsg(msg, "Аккаунт создан!", "ok");
    tmrGoal("register");
    window.safeYmGoal("register");
    setTimeout(() => { location.href = "/neobrain/chat?new=1"; }, 300);
  } catch (err) {
    setMsg(msg, "Сервер недоступен. Проверьте соединение и попробуйте ещё раз.", "error");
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
            setTimeout(() => { location.href = "/neobrain/dashboard?vk=1"; }, 400);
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
//  Вход через Яндекс ID: серверный authorization code flow.
//  Кнопка #yandexLoginBtn рендерится сервером только если OAuth настроен
//  (см. login.ejs) и использует УЖЕ существующий серверный поток:
//    GET /api/yandex/auth-url (публичный, без CSRF) → { url } на oauth.yandex.ru
//    → Яндекс редиректит браузер на /api/yandex/callback → сервер делает
//    find-or-create по yandexId и ставит SSO-сессию → кабинет.
//
//  ВАЖНО. Раньше здесь был официальный виджет YaAuthSuggest (implicit token
//  flow): грузили SDK с yastatic.net/s3/passport-auth-suggest/ya-auth-suggest-
//  1.0.2.js и звали window.YaAuthSuggest.init(...). Но Яндекс СНЯЛ этот виджет
//  с поддержки: скрипт на CDN и документация отдают 404, кнопка не
//  рендерилась вообще. Поэтому кнопка — обычный button, который просто
//  открывает проверенный authorization code flow. Серверная часть
//  (/api/yandex/token) осталась для обратной совместимости, но не используется.
// =============================================================================
(function initYandexLogin() {
  const btn = document.getElementById("yandexLoginBtn");
  if (!btn) return;
  const msg = document.getElementById("yandexMsg");
  btn.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/yandex/auth-url", { credentials: "same-origin" });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Яндекс не вернул ссылку входа");
      }
      if (msg) msg.textContent = "Переводим на Яндекс…";
      location.href = data.url; // полная навигация: Яндекс → callback → кабинет
    } catch (e) {
      if (msg) msg.textContent = "Не удалось войти через Яндекс: " + e.message;
    }
  });
})();

// Яндекс-колбэк вернул нас сюда с ошибкой (?yandex=error) — подсказываем
// пользователю, как войти, вместо молчаливой пустой страницы.
(function showYandexError() {
  const p = new URLSearchParams(location.search);
  if (p.get("yandex") !== "error") return;
  const msg = document.getElementById("yandexMsg") || document.getElementById("loginMsg");
  if (msg) msg.textContent = "Не удалось войти через Яндекс. Попробуйте ещё раз или используйте email и пароль.";
})();
