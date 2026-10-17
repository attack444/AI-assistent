// =============================================================================
//  Табы для модалки «Кошелёк».
//
//  Модалка содержит 4 секции:
//    - 🗝️ Сундук  (data-chest-tab="chest")
//    - 🔄 Обмен   (data-chest-tab="exchange")
//    - 💳 Кредиты (data-chest-tab="credits" — добавляет wallet-web.js)
//    - 💎 Донат   (data-chest-tab="donate")
//
//  Показываем по одной секции за раз. main.js находит свои элементы по id —
//  табы не влияют на его работу (скрываем CSS-ом, не удаляем из DOM).
//
//  Использование: активируется автоматически при импорте. Клик по табу
//  переключает .active + скрывает/показывает секции.
// =============================================================================

function init() {
  const tabs = document.getElementById("chest-tabs");
  if (!tabs) return;

  const buttons = tabs.querySelectorAll("[data-chest-target]");
  if (!buttons.length) return;

  // Клик по табу → switchTab(target)
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-chest-target");
      switchTab(target);
    });
  });

  // При открытии модалки — показываем первый таб (Сундук).
  const modal = document.getElementById("chest-modal");
  if (modal) {
    const observer = new MutationObserver(() => {
      if (modal.classList.contains("visible")) {
        // Найдём активный таб (по умолчанию первый).
        const activeTab = tabs.querySelector(".chest-tab.active");
        if (activeTab) {
          switchTab(activeTab.getAttribute("data-chest-target"));
        } else {
          switchTab("chest");
        }
      }
    });
    observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
  }
}

function switchTab(target) {
  if (!target) return;

  // Обновляем активность кнопок
  document.querySelectorAll("[data-chest-target]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-chest-target") === target);
  });

  // Обновляем видимость секций
  // wallet-web.js может добавить свою секцию с data-chest-tab="credits" —
  // она тоже будет участвовать в переключении (если уже добавлена).
  document.querySelectorAll("#chest-modal [data-chest-tab]").forEach((section) => {
    const tab = section.getAttribute("data-chest-tab");
    if (tab === target) {
      section.removeAttribute("data-chest-tab-hidden");
    } else {
      section.setAttribute("data-chest-tab-hidden", "");
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
