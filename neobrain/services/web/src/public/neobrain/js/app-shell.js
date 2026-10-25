// =============================================================================
//  App-shell — drawer сайдбара на мобилке (2026-10-25).
//  Открывается кнопкой #appBurger, закрывается #appSidebarClose или кликом
//  по пункту меню. На десктопе бургер скрыт (display:none), sidebar всегда виден.
// =============================================================================
(function () {
  "use strict";
  var sidebar = document.getElementById("appSidebar");
  var burger = document.getElementById("appBurger");
  var close = document.getElementById("appSidebarClose");
  if (!sidebar || !burger) return;

  var overlay = document.getElementById("appOverlay");

  function openSidebar() {
    sidebar.classList.add("open");
    if (overlay) overlay.classList.add("show");
  }
  function closeSidebar() {
    sidebar.classList.remove("open");
    if (overlay) overlay.classList.remove("show");
  }

  burger.addEventListener("click", openSidebar);

  if (close) close.addEventListener("click", closeSidebar);
  if (overlay) overlay.addEventListener("click", closeSidebar);

  // Клик по пункту меню → закрываем drawer (на мобилке)
  sidebar.addEventListener("click", function (e) {
    var link = e.target.closest(".app-nav-item");
    if (link && !e.target.closest(".app-nav-add")) {
      sidebar.classList.remove("open");
    }
  });
})();
