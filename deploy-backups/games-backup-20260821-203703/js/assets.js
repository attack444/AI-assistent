// Страница "Ассеты и исходники" — заявка через общий /api/leads (тот же
// эндпоинт, что и лендинг SEO-услуг, просто source="games-assets").
document.querySelectorAll(".asset-pick").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById("assetGameSelect").value = btn.dataset.slug;
    document.getElementById("assets-form").scrollIntoView({ behavior: "smooth", block: "start" });
    document.querySelector('#assetLeadForm [name="name"]')?.focus();
  });
});

document.getElementById("assetLeadForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = document.getElementById("assetLeadMsg");
  const btn = f.querySelector('button[type="submit"]');
  btn.disabled = true;
  const prevText = btn.textContent;
  btn.textContent = "Отправляем…";
  try {
    const res = await nbFetch("/api/leads", {
      method: "POST",
      body: JSON.stringify({
        name: f.name.value,
        contact: f.contact.value,
        service: f.service.value || "other",
        message: f.message.value,
        source: f.source.value,
        website: f.website.value,
      }),
    });
    const d = await res.json();
    msg.textContent = res.ok ? "Заявка отправлена ✓ ответим в течение рабочего дня" : (d.error || "Не удалось отправить");
    if (res.ok) f.reset();
  } catch (err) {
    msg.textContent = "Ошибка сети — попробуйте ещё раз";
  }
  btn.disabled = false;
  btn.textContent = prevText;
});
