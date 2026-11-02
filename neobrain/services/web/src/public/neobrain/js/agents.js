// Каталог ролей: клиентский поиск по данным, которые отдал backend.
(function () {
  "use strict";
  function init() {
    const input = document.getElementById("agentsSearch");
    const cards = Array.from(document.querySelectorAll("[data-agent-search]"));
    const empty = document.getElementById("agentsEmpty");
    if (!input) return;
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      cards.forEach((card) => {
        const hit = !q || (card.dataset.agentSearch || "").includes(q);
        card.hidden = !hit;
        if (hit) shown++;
      });
      if (empty) empty.hidden = shown !== 0;
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
