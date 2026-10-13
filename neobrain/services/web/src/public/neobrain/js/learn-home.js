// Гостевой XP/streak на странице каталога обучения.
(function () {
  const GUEST_KEY = "nb-learn-guest";
  const el = document.getElementById("learnGuestStats");
  if (el) {
    function load() {
      try {
        return JSON.parse(localStorage.getItem(GUEST_KEY) || "{}");
      } catch {
        return {};
      }
    }

    const data = load();
    if (data.xp || data.streak) {
      const level = Math.floor((data.xp || 0) / 50) + 1;
      let html = `<span class="learn-stat"><strong>${data.xp || 0}</strong> XP · ур. ${level}</span>`;
      if (data.streak) html += ` <span class="learn-stat learn-streak">🔥 ${data.streak} дн.</span>`;
      if (data.lastCourseSlug && data.lastLessonSlug) {
        html += ` <a class="btn primary" href="/neobrain/learn/${data.lastCourseSlug}/${data.lastLessonSlug}">Продолжить урок</a>`;
      }
      el.innerHTML = html;
      el.hidden = false;
      el.className = "learn-stats-bar";
    }
  }
})();

// Фильтры каталога курсов: по уровню и по треку, без перезагрузки.
// Карточки скрываются по data-level/data-track, счётчик и пустое состояние
// обновляются живьём (аналог фильтра каталога игр /games/catalog).
(function () {
  var levelRow = document.getElementById("learnLevelFilters");
  var trackRow = document.getElementById("learnTrackFilters");
  var items = document.querySelectorAll(".learn-filter-item");
  var groups = document.querySelectorAll(".learn-filter-group");
  var count = document.getElementById("learnFilterCount");
  var empty = document.getElementById("learnFilterEmpty");
  if ((!levelRow && !trackRow) || !items.length) return;

  var level = "all";
  var track = "all";

  function plural(n) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return "курс";
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "курса";
    return "курсов";
  }

  function refresh() {
    var visible = 0;
    items.forEach(function (c) {
      var okLevel = level === "all" || c.dataset.level === level;
      var okTrack = track === "all" || c.dataset.track === track;
      var show = okLevel && okTrack;
      c.style.display = show ? "" : "none";
      if (show) visible++;
    });
    // Секции треков: показываем, только если в них остались видимые карточки.
    groups.forEach(function (g) {
      var any = g.querySelectorAll('.learn-filter-item:not([style*="display: none"])').length > 0;
      g.style.display = any ? "" : "none";
    });
    if (count) count.textContent = "Показано курсов: " + visible + " " + plural(visible);
    if (empty) empty.hidden = visible > 0;
  }

  function bindRow(row, onPick) {
    if (!row) return;
    row.addEventListener("click", function (e) {
      var b = e.target.closest(".filter-chip");
      if (!b) return;
      row.querySelectorAll(".filter-chip").forEach(function (x) { x.classList.toggle("active", x === b); });
      onPick(b.dataset.filter);
      refresh();
    });
  }

  bindRow(levelRow, function (f) { level = f; });
  bindRow(trackRow, function (f) { track = f; });
  refresh();
})();
