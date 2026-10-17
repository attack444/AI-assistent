// =============================================================================
//  RUM: Core Web Vitals -> POST /api/analytics/event (name: web_vitals).
//  Одно событие на просмотр страницы. Не блокирует загрузку, не ломает страницу.
// =============================================================================
(function () {
  "use strict";
  if (!("PerformanceObserver" in window)) return;
  var lcp = 0, cls = 0, inp = 0, sent = false;

  try {
    new PerformanceObserver(function (l) {
      var e = l.getEntries(), last = e[e.length - 1];
      if (last) lcp = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (e) {}
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) { if (!e.hadRecentInput) cls += e.value; });
    }).observe({ type: "layout-shift", buffered: true });
  } catch (e) {}
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) { if (e.duration > inp) inp = e.duration; });
    }).observe({ type: "event", buffered: true, durationThreshold: 40 });
  } catch (e) {}

  function flush() {
    if (sent) return;
    sent = true;
    var nav = performance.getEntriesByType("navigation")[0] || {};
    var data = {
      lcp: Math.round(lcp),
      cls: Math.round(cls * 1000) / 1000,
      inp: Math.round(inp),
      ttfb: Math.round(nav.responseStart || 0),
      load: Math.round(nav.loadEventEnd || 0),
      page: location.pathname,
      vw: window.innerWidth,
      conn: (navigator.connection && navigator.connection.effectiveType) || ""
    };
    try {
      var payload = JSON.stringify({ name: "web_vitals", props: data });
      if (navigator.sendBeacon && navigator.sendBeacon("/api/analytics/event", new Blob([payload], { type: "application/json" }))) return;
      fetch("/api/analytics/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true
      }).catch(function () {});
    } catch (e) {}
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flush();
  });
  setTimeout(flush, 10000);
})();

