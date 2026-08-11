// Отзывы: форма отправки (uslugi/games) + рендер списка одобренных отзывов.
// Подключается на страницах с элементами #reviewForm / #reviewsList
// (data-source="uslugi" или "games" на #reviewsList определяет, что грузим).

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
