// Справка: фильтр карточек по поиску.
(function () {
  "use strict";
  function init() {
    const input = document.getElementById("helpSearch");
    const empty = document.getElementById("helpEmpty");
    const cards = Array.from(document.querySelectorAll("[data-help-card]"));
    if (!input) return;
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      cards.forEach((card) => {
        const hit = !q || (card.dataset.search || "").includes(q);
        card.hidden = !hit;
        if (hit) shown++;
      });
      if (empty) empty.hidden = shown !== 0;
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
