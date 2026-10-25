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

  burger.addEventListener("click", function () {
    sidebar.classList.add("open");
  });

  if (close) {
    close.addEventListener("click", function () {
      sidebar.classList.remove("open");
    });
  }

  // Клик по пункту меню → закрываем drawer (на мобилке)
  sidebar.addEventListener("click", function (e) {
    var link = e.target.closest(".app-nav-item");
    if (link && !e.target.closest(".app-nav-add")) {
      sidebar.classList.remove("open");
    }
  });
})();
