// Гостевой XP/streak на странице каталога обучения.
(function () {
  const GUEST_KEY = "nb-learn-guest";
  const el = document.getElementById("learnGuestStats");
  if (!el) return;

  function load() {
    try {
      return JSON.parse(localStorage.getItem(GUEST_KEY) || "{}");
    } catch {
      return {};
    }
  }

  const data = load();
  if (!data.xp && !data.streak) return;

  const level = Math.floor((data.xp || 0) / 50) + 1;
  let html = `<span class="learn-stat"><strong>${data.xp || 0}</strong> XP · ур. ${level}</span>`;
  if (data.streak) html += ` <span class="learn-stat learn-streak">🔥 ${data.streak} дн.</span>`;
  if (data.lastCourseSlug && data.lastLessonSlug) {
    html += ` <a class="btn primary" href="/neobrain/learn/${data.lastCourseSlug}/${data.lastLessonSlug}">Продолжить урок</a>`;
  }
  el.innerHTML = html;
  el.hidden = false;
  el.className = "learn-stats-bar";
})();
