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
//  Вход через VK (OAuth): кнопка на странице входа. Жмём → просим у сервера
//  ссылку на oauth.vk.com (/api/vk/auth-url) → полный переход на VK. Оттуда
//  VK редиректит обратно на /api/vk/callback, сервер сам ставит сессию и ведёт
//  в кабинет — на этой странице мы больше не появляемся.
//  Кнопка рендерится сервером только если OAuth VK настроен (см. login.ejs).
// =============================================================================
document.getElementById("vkLoginBtn")?.addEventListener("click", async () => {
  const btn = document.getElementById("vkLoginBtn");
  const msg = document.getElementById("vkMsg");
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Переходим к VK…";
  try {
    const res = await nbFetch("/api/vk/auth-url");
    const data = await res.json();
    if (!res.ok || !data.url) throw new Error(data.error || "вход через VK не настроен");
    // Полный уход со страницы — назад вернёмся уже залогиненными в кабинет.
    location.href = data.url;
  } catch (e) {
    if (btn) btn.disabled = false;
    if (msg) msg.textContent = "Не удалось начать вход через VK: " + e.message;
  }
});

// VK-колбэк вернул нас сюда с ошибкой (?vk=error) — подсказываем пользователю,
// как войти, вместо молчаливой пустой страницы.
(function showVkError() {
  const p = new URLSearchParams(location.search);
  if (p.get("vk") !== "error") return;
  const msg = document.getElementById("vkMsg") || document.getElementById("loginMsg");
  if (msg) msg.textContent = "Не удалось войти через VK. Попробуйте ещё раз или используйте email и пароль.";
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
