// Справка: поиск по разделам и статьям, без перезагрузки.
(function () {
  "use strict";
  function init() {
    const input = document.getElementById("helpSearch");
    const empty = document.getElementById("helpEmpty");
    const count = document.getElementById("helpArticlesCount");
    const sections = Array.from(document.querySelectorAll("[data-help-card]"));
    const articles = Array.from(document.querySelectorAll("[data-help-article]"));
    if (!input) return;

    function apply() {
      const q = input.value.trim().toLowerCase();
      let shownArticles = 0;
      sections.forEach((card) => {
        const hit = !q || (card.dataset.search || "").includes(q);
        card.hidden = !hit;
      });
      articles.forEach((card) => {
        const hit = !q || (card.dataset.search || "").includes(q);
        card.hidden = !hit;
        if (hit) shownArticles++;
      });
      if (count) count.textContent = q ? `${shownArticles} из ${articles.length}` : `${articles.length} статей`;
      if (empty) empty.hidden = !q || shownArticles > 0 || sections.some((c) => !c.hidden);
    }

    input.addEventListener("input", apply);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        input.value = "";
        apply();
        input.blur();
      }
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.focus();
      }
    });
    apply();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
