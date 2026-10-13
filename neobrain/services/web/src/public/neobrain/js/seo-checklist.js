// Чек-лист SEO-аудита на главной (ТЗ 1.6): прогресс-бар + сохранение в localStorage.
// Прогресс живёт в ключе nb_seo_check — пользователь может вернуться и продолжить.
(function () {
  "use strict";

  var KEY = "nb_seo_check";
  var TOTAL = 8;

  var list = document.getElementById("seoChecklist");
  var fill = document.getElementById("seoProgressFill");
  var label = document.getElementById("seoProgressLabel");
  var bar = document.getElementById("seoProgressFill") && document.querySelector(".seo-progress");
  if (!list || !fill || !label) return;

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "{}");
    } catch {
      return {};
    }
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* localStorage недоступен (private mode) — просто не сохраняем */
    }
  }

  function countChecked(state) {
    var n = 0;
    for (var k in state) {
      if (state[k]) n++;
    }
    return Math.min(n, TOTAL);
  }

  function render() {
    var state = load();
    var checked = countChecked(state);
    var pct = Math.round((checked / TOTAL) * 100);
    fill.style.width = pct + "%";
    fill.setAttribute("aria-valuenow", String(checked));
    if (bar) bar.setAttribute("aria-valuenow", String(checked));
    label.textContent = checked === TOTAL
      ? "Все " + TOTAL + " параметров проверено — отлично! 🎉"
      : checked + " из " + TOTAL + " параметров проверено";
    label.classList.toggle("done", checked === TOTAL);
    // Синхронизируем чекбоксы с сохранённым состоянием.
    var boxes = list.querySelectorAll("input[type='checkbox']");
    boxes.forEach(function (box) {
      box.checked = !!state[box.dataset.seoKey];
    });
  }

  list.addEventListener("change", function (e) {
    var box = e.target;
    if (!box || box.type !== "checkbox" || !box.dataset.seoKey) return;
    var state = load();
    state[box.dataset.seoKey] = box.checked;
    save(state);
    render();
  });

  render();
})();
