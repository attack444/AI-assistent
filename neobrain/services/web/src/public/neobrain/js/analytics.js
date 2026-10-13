// =============================================================================
//  Клиентский трекер событий (оба сайта). Декларативный: любой элемент с
//  data-track="имя_события" шлёт событие по клику; дополнительные параметры —
//  JSON из data-track-props, скалярное значение — data-track-value. Также
//  доступен window.trackEvent(name, props) для вызова из любого JS.
//
//  События уходят на POST /api/analytics/event (fire-and-forget): не блокируют
//  и не ломают страницу при недоступности сети. page_view при этом пишется
//  сервером автоматически (middleware/analytics.js), дублировать не нужно.
// =============================================================================
(function () {
  "use strict";

  function send(name, props) {
    try {
      var payload = JSON.stringify({
        name: String(name || "").slice(0, 64),
        props: props || {},
      });
      if (navigator.sendBeacon) {
        var ok = navigator.sendBeacon(
          "/api/analytics/event",
          new Blob([payload], { type: "application/json" })
        );
        if (ok) return;
      }
      fetch("/api/analytics/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(function () {});
    } catch (e) {
      /* аналитика не должна ломать страницу */
    }
  }

  window.trackEvent = send;

  function onClick(e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-track]") : null;
    if (!el) return;
    var name = el.getAttribute("data-track");
    if (!name) return;
    var props = {};
    var raw = el.getAttribute("data-track-props");
    if (raw) {
      try {
        props = JSON.parse(raw);
      } catch (_) {
        props = {};
      }
    }
    if (el.hasAttribute("data-track-value")) {
      props.value = el.getAttribute("data-track-value");
    }
    send(name, props);
  }

  document.addEventListener("click", onClick, true);
})();
