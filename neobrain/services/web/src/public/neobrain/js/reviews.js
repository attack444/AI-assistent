// Отзывы: форма отправки (/games/about) + рендер списка одобренных отзывов.
// Подключается на страницах с элементами #reviewForm / #reviewsList
// (data-source="games" на #reviewsList определяет, что грузим;
// "uslugi" — историческое значение отзывов со старой страницы услуг).

function reviewStars(n) {
  return "★".repeat(n) + "☆".repeat(5 - n);
}

async function loadApprovedReviews() {
  const list = document.getElementById("reviewsList");
  if (!list) return;
  const source = list.dataset.source || "uslugi";
  try {
    const res = await fetch(`/api/reviews?source=${encodeURIComponent(source)}`);
    const data = await res.json();
    if (!data.reviews || !data.reviews.length) {
      list.innerHTML = '<p class="hint">Отзывов пока нет — станьте первым!</p>';
      return;
    }
    list.innerHTML = data.reviews.map((r) => `
      <div class="card review-card">
        <p class="review-stars">${reviewStars(r.rating)}</p>
        <p>${escapeHtml(r.text)}</p>
        <p class="muted tiny">— ${escapeHtml(r.name)}, ${new Date(r.createdAt).toLocaleDateString("ru-RU")}</p>
      </div>
    `).join("");
  } catch {
    list.innerHTML = '<p class="hint">Не получилось загрузить отзывы.</p>';
  }
}

document.getElementById("reviewForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("reviewMsg");
  const data = Object.fromEntries(new FormData(form).entries());
  msg.textContent = "Отправляем…";
  try {
    const res = await nbFetch("/api/reviews", { method: "POST", body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      msg.textContent = body.error || "Не получилось отправить, попробуйте ещё раз";
      return;
    }
    msg.textContent = body.message || "Спасибо за отзыв!";
    form.reset();
  } catch {
    msg.textContent = "Сеть недоступна, попробуйте позже";
  }
});

loadApprovedReviews();

// =============================================================================
//  Слайдер отзывов для SSR-блоков (.reviews-slider).
//  Работает поверх готовой SSR-разметки: все отзывы уже в HTML (Google видит),
//  JS только оборачивает сетку в слайдер-трек и добавляет стрелки/точки.
//  Если карточек ≤ 3 (или меньше трёх колонок влезает) — слайдер не активируется.
// =============================================================================
function initReviewsSlider() {
  const sliders = document.querySelectorAll(".reviews-slider:not([data-slider-init])");
  sliders.forEach((slider) => {
    slider.dataset.sliderInit = "1";

    // Внутренний grid → превращаем в трек
    const grid = slider.querySelector(".reviews-grid");
    if (!grid) return;

    const cards = Array.from(grid.querySelectorAll(".review-card"));
    if (cards.length < 2) return; // смысла нет

    // Оборачиваем grid в .reviews-track
    const track = document.createElement("div");
    track.className = "reviews-track";
    while (grid.firstChild) track.appendChild(grid.firstChild);
    grid.appendChild(track);
    grid.classList.remove("reviews-grid");
    grid.classList.add("reviews-slider-track");

    // Сколько карточек показывать за раз (по CSS: 3/2/1)
    const visibleCount = () => {
      const w = window.innerWidth;
      if (w < 600) return 1;
      if (w < 900) return 2;
      return 3;
    };

    let current = 0;
    const total = cards.length;
    const maxIndex = () => Math.max(0, total - visibleCount());

    // Стрелки
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "reviews-arrow prev";
    prevBtn.setAttribute("aria-label", "Предыдущие отзывы");
    prevBtn.textContent = "‹";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "reviews-arrow next";
    nextBtn.setAttribute("aria-label", "Следующие отзывы");
    nextBtn.textContent = "›";

    // Точки
    const dotsWrap = document.createElement("div");
    dotsWrap.className = "reviews-dots";

    const dotCount = () => maxIndex() + 1;
    function renderDots() {
      dotsWrap.innerHTML = "";
      const count = dotCount();
      for (let i = 0; i < count; i++) {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "reviews-dot" + (i === current ? " is-active" : "");
        dot.setAttribute("aria-label", "Отзывы " + (i + 1));
        dot.addEventListener("click", () => { current = i; update(); });
        dotsWrap.appendChild(dot);
      }
    }

    function update() {
      const w = grid.clientWidth;
      const gap = 16;
      const cardW = (w - gap * (visibleCount() - 1)) / visibleCount();
      const offset = current * (cardW + gap);
      track.style.transform = "translateX(" + (-offset) + "px)";
      prevBtn.disabled = current <= 0;
      nextBtn.disabled = current >= maxIndex();
      // Обновляем активную точку
      const dots = dotsWrap.querySelectorAll(".reviews-dot");
      dots.forEach((d, i) => d.classList.toggle("is-active", i === current));
    }

    prevBtn.addEventListener("click", () => { current = Math.max(0, current - 1); update(); });
    nextBtn.addEventListener("click", () => { current = Math.min(maxIndex(), current + 1); update(); });

    // Автопрокрутка каждые 5 сек (пока пользователь не тронул)
    let autoplay = setInterval(() => {
      current = (current >= maxIndex()) ? 0 : current + 1;
      update();
    }, 5000);
    slider.addEventListener("mouseenter", () => clearInterval(autoplay));
    slider.addEventListener("touchstart", () => clearInterval(autoplay), { passive: true });

    // Реакция на resize
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (current > maxIndex()) current = maxIndex();
        renderDots();
        update();
      }, 150);
    });

    // Вставляем стрелки и точки
    slider.appendChild(prevBtn);
    slider.appendChild(nextBtn);
    slider.appendChild(dotsWrap);

    renderDots();
    update();
  });
}

// Запускаем после загрузки DOM
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initReviewsSlider);
} else {
  initReviewsSlider();
}
