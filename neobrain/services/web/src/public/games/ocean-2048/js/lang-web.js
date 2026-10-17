// =============================================================================
//  Переключатель языка интерфейса игры (RU / EN).
//
//  Инфраструктура i18n уже есть: 142 переведённых строки, setLang/getLang
//  в i18n.js. Не было только UI для переключения — язык брался с платформы
//  (VK/Яндекс) или падал в 'ru' по умолчанию.
//
//  Этот модуль:
//   1) Добавляет блок «🌐 Язык» в settings-modal (рядом с темой/скином).
//   2) При клике: setLang('ru'|'en') → applyDom() → сохранение в localStorage.
//   3) При загрузке: i18n.js уже читает localStorage.ocean2048_lang —
//      переключение переживает F5.
//
//  Не трогает main.js и HTML игры — всё создаётся из JS.
// =============================================================================
import { setLang, getLang, applyDom } from "./i18n.js";

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mount);
} else {
  mount();
}

function mount() {
  const settingsModal = document.getElementById("settings-modal");
  if (!settingsModal) return;
  const container = settingsModal.querySelector(".settings-modal");
  if (!container) return;

  // Не дублируем, если уже вставлено.
  if (document.getElementById("lang-group")) return;

  // Ищем первый .setting-group — вставим перед ним.
  const firstGroup = container.querySelector(".setting-group");
  if (!firstGroup) return;

  const current = getLang(); // "ru" | "en"

  const group = document.createElement("div");
  group.className = "setting-group";
  group.id = "lang-group";
  group.innerHTML = `
    <div class="setting-label">🌐 Язык / Language</div>
    <div class="setting-options">
      <button type="button" class="btn btn-ghost setting-btn lang-btn" data-lang="ru"
              ${current === "ru" ? 'style="border-color:var(--gold-bright);box-shadow:0 0 0 2px rgba(255,215,0,.4)"' : ""}>
        🇷🇺 Русский
      </button>
      <button type="button" class="btn btn-ghost setting-btn lang-btn" data-lang="en"
              ${current === "en" ? 'style="border-color:var(--gold-bright);box-shadow:0 0 0 2px rgba(255,215,0,.4)"' : ""}>
        🇬🇧 English
      </button>
    </div>
  `;
  container.insertBefore(group, firstGroup);

  // Обработчик клика
  group.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const lang = btn.dataset.lang;
      if (lang === getLang()) return;
      setLang(lang);
      applyDom();
      // Перерисовка выделения кнопок.
      group.querySelectorAll(".lang-btn").forEach((b) => {
        if (b === btn) {
          b.style.borderColor = "var(--gold-bright)";
          b.style.boxShadow = "0 0 0 2px rgba(255,215,0,.4)";
        } else {
          b.style.borderColor = "";
          b.style.boxShadow = "";
        }
      });
      // Обновляем атрибут lang у html (a11y + правильные переносы).
      try { document.documentElement.lang = lang === "en" ? "en" : "ru"; } catch {}
    });
  });
}
