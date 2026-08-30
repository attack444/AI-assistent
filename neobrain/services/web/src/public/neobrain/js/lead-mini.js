// Компактная форма сбора контактов на главной neobrain.site.
// Публичная (без входа), с CSRF-кукой (выдаётся на любой GET странице, см. csrfIssue).
// Использует тот же контракт /api/leads, что и форма на /neobrain/uslugi (leadController).
document.getElementById("leadMiniForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const msg = document.getElementById("leadMiniMsg");
  const data = Object.fromEntries(new FormData(form).entries());
  data.source = "home";
  data.service = "seo-audit";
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
