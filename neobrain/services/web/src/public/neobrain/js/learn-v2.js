// Каталог обучения: поиск, уровень, направления. Без запросов к LLM.
(function () {
  "use strict";

  function init() {
    const search = document.getElementById("learnSearch");
    const level = document.getElementById("learnLevel");
    const cards = Array.from(document.querySelectorAll("[data-learn-course]"));
    const empty = document.getElementById("learnEmpty");
    const trackButtons = Array.from(document.querySelectorAll("[data-learn-track]"));
    let track = "";

    function apply() {
      const q = (search && search.value ? search.value : "").trim().toLowerCase();
      const lv = level ? level.value : "";
      let shown = 0;
      cards.forEach((card) => {
        const text = card.dataset.search || "";
        const ok = (!q || text.includes(q)) && (!lv || card.dataset.level === lv) && (!track || card.dataset.track === track);
        card.hidden = !ok;
        if (ok) shown++;
      });
      if (empty) empty.hidden = shown !== 0;
    }

    search?.addEventListener("input", apply);
    level?.addEventListener("change", apply);
    trackButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        trackButtons.forEach((b) => b.classList.toggle("is-active", b === btn));
        track = btn.dataset.learnTrack || "";
        apply();
      });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
