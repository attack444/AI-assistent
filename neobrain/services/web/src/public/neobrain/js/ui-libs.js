// Общие UI-библиотеки: NProgress для переходов, SweetAlert2 — точечно в
// страницах. Никаких глобальных перехватов форм: только внутренние ссылки.
(function () {
  "use strict";
  if (window.NProgress) {
    window.NProgress.configure({ showSpinner: false, minimum: 0.12, trickleSpeed: 120 });
    document.addEventListener("click", function (e) {
      const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      if (a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") || "";
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) return;
      try {
        const u = new URL(href, location.href);
        if (u.origin !== location.origin) return;
        if (u.pathname === location.pathname && u.search === location.search) return;
        window.NProgress.start();
      } catch (_) {}
    });
    window.addEventListener("pageshow", function () { window.NProgress.done(); });
  }
})();
