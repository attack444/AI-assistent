// Подписка на новости игр 5mb2 (Волна 9b, §4.4): email-сбор без регистрации.
// Использует тот же контракт /api/leads, что и формы на neobrain (leadController),
// но с source="games" и service="newsletter" — так в админке видно источник.
// Цель Метрики 5mb2: news_subscribe (создать в интерфейсе, см. BUSINESS_AUDIT_SITES.md §7).
document.getElementById("newsletterForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("newsletterMsg");
  const data = Object.fromEntries(new FormData(form).entries());
  // leadSchema (leadController) требует name — для подписки имя не спрашиваем,
  // подставляем служебное, чтобы в админке было понятно, что это подписчик.
  data.name = data.name || "Подписчик новостей 5MB2";
  data.source = "games";
  data.service = "newsletter";
  data.message = "Подписка на новости игр 5MB2";
  msg.textContent = "Подписываем…";
  try {
    const res = await nbFetch("/api/leads", { method: "POST", body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      msg.textContent = body.error || "Не получилось подписаться, попробуйте ещё раз";
      return;
    }
    window.safeYmGoal("news_subscribe");
    msg.textContent = "Готово! Первый выпуск новостей придёт на почту.";
    form.reset();
  } catch {
    msg.textContent = "Сеть недоступна, попробуйте позже";
  }
});
