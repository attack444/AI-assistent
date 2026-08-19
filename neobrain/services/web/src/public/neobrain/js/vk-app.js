// =============================================================================
//  VK Mini App NeoBrain — клиентский вход.
//  Если сервер уже получил launch params в query и проверил подпись
//  (data-vk-authed="true"), скрипт ничего не делает. Иначе (VK часто шлёт
//  params во фрагменте URL) — получаем их через vk-bridge и отправляем на
//  POST /api/vk/mini-login, где сервер повторно проверяет MD5-подпись
//  (VK_APP_SECRET): подделать чужой vk_user_id без секрета невозможно.
// =============================================================================
(function () {
  const body = document.body;
  if (!body || body.dataset.vkAuthed === "true") return; // уже вошли на сервере

  const needsLogin = body.dataset.vkNeedsLogin === "true";
  const loadingEl = document.getElementById("vkAppLoading");
  const fallbackEl = document.getElementById("vkAppFallback");
  const fallbackMsg = document.getElementById("vkAppFallbackMsg");

  function showFallback(text) {
    if (loadingEl) loadingEl.hidden = true;
    if (fallbackEl) fallbackEl.hidden = false;
    if (fallbackMsg) fallbackMsg.textContent = text;
  }

  if (!needsLogin) return; // ошибка/не настроен — сообщение уже на странице

  // Double-submit CSRF (как nbFetch в common.js, но без подключения common.js —
  // мини-приложение и так лёгкое): повторяем токен из куки csrf в заголовке.
  function csrfToken() {
    const m = document.cookie.match(/(?:^|; )csrf=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : "";
  }

  const bridge = window.vkBridge;
  if (!bridge) {
    showFallback("Запущен не в VK? Откройте приложение в клиенте VK (мобильном или веб-версии), чтобы войти автоматически.");
    return;
  }

  bridge
    .send("VKWebAppGetLaunchParams")
    .then((data) => {
      // data.params — объект вида { vk_user_id, vk_app_id, sign, ... }.
      const p = (data && data.params) || {};
      const qs = Object.keys(p)
        .filter((k) => p[k] !== undefined && p[k] !== null && p[k] !== "")
        .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(p[k]))
        .join("&");

      if (!qs || !p.sign || !p.vk_user_id) {
        showFallback("VK не передал параметры запуска. Попробуйте открыть приложение из раздела «Сервисы» в клиенте VK.");
        return;
      }

      return fetch("/api/vk/mini-login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken(),
        },
        body: JSON.stringify({ params: qs }),
      })
        .then((res) => res.json())
        .then((d) => {
          if (d && d.ok) {
            location.reload(); // сервер создал сессию — страница перерисуется как кабинет
          } else {
            showFallback((d && d.error) || "Не удалось войти через VK. Попробуйте ещё раз.");
          }
        })
        .catch(() => showFallback("Ошибка сети при входе. Попробуйте ещё раз."));
    })
    .catch(() => showFallback("Не удалось получить параметры VK. Перезапустите приложение и попробуйте снова."));
})();
