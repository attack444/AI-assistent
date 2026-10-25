// =============================================================================
//  Трекер для КЛИЕНТСКИХ САЙТОВ (2026-10-25).
//  Подключается на опубликованных сайтах клиентов:
//    <script src="https://neobrain.site/static/neobrain/js/track.js"
//            data-project="<projectId>"></script>
//  Шлёт page_view на /api/analytics/track (beacon, fire-and-forget).
// =============================================================================
(function () {
  "use strict";
  var script = document.currentScript ||
    document.querySelector('script[data-project][src*="/track.js"]');
  if (!script) return;
  var projectId = script.getAttribute("data-project");
  if (!projectId) return;

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  var SID_KEY = "nb_pv_sid_" + projectId;
  var sessionId;
  try {
    sessionId = localStorage.getItem(SID_KEY);
    if (!sessionId) {
      sessionId = uuid();
      localStorage.setItem(SID_KEY, sessionId);
    }
  } catch (_) {
    sessionId = uuid();
  }

  function send(payload) {
    try {
      // ВАЖНО: не используем navigator.sendBeacon для cross-origin с
      // application/json — браузер молча дропает такие запросы (beacon не
      // умеет CORS preflight), а sendBeacon() при этом возвращает true.
      // fetch с keepalive:true ведёт себя как beacon (доживает до закрытия
      // вкладки), но корректно проходит preflight — CORS уже разрешён.
      fetch("https://neobrain.site/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
        credentials: "omit",
      }).catch(function () {});
    } catch (_) {}
  }

  send({
    projectId: projectId,
    path: location.pathname + location.search,
    referrer: document.referrer || "",
    sessionId: sessionId,
  });
})();
