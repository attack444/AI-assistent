// Форма заявки на лендинге услуг (/neobrain/uslugi). Публичная — без входа,
// но с CSRF (кука выдаётся на любой GET страницы, см. csrfIssue).
document.querySelectorAll(".lead-pick").forEach((btn) => {
  btn.addEventListener("click", () => {
    const select = document.getElementById("leadService");
    if (select) select.value = btn.dataset.service || "other";
    document.getElementById("lead-form")?.scrollIntoView({ behavior: "smooth" });
  });
});

document.getElementById("leadForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("leadMsg");
  const data = Object.fromEntries(new FormData(form).entries());
  msg.textContent = "Отправляем…";
  try {
    const res = await nbFetch("/api/leads", { method: "POST", body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      msg.textContent = body.error || "Не получилось отправить, попробуйте ещё раз";
      return;
    }
    window.safeYmGoal("lead_audit");
    msg.textContent = "Спасибо! Ответим в течение рабочего дня.";
    form.reset();
  } catch {
    msg.textContent = "Сеть недоступна, попробуйте позже";
  }
});
