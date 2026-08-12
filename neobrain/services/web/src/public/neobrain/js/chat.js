// Агент: сначала «Показать цену» (quote), затем «Запустить» (run).
document.getElementById("quoteBtn")?.addEventListener("click", async () => {
  const res = await nbFetch("/api/agent/quote", {
    method: "POST",
    body: JSON.stringify({
      instruction: document.getElementById("instruction").value,
      diffText: document.getElementById("diffText").value,
    }),
  });
  const q = await res.json();
  document.getElementById("priceBadge").textContent =
    `≈ ${q.costRub} ₽ · модель ${q.model} · ~${q.promptTokens} вход. токенов`;
});

// Потоковый запуск: текст модели дописывается в answerText по мере
// поступления (SSE), а не появляется целиком после долгой паузы.
document.getElementById("runBtn")?.addEventListener("click", async () => {
  const btn = document.getElementById("runBtn");
  btn.disabled = true;
  btn.textContent = "Работаю…";
  const box = document.getElementById("answerBox");
  const metaEl = document.getElementById("answerMeta");
  const textEl = document.getElementById("answerText");
  box.style.display = "block";
  metaEl.textContent = "Печатает…";
  textEl.textContent = "";

  try {
    const res = await nbFetch("/api/agent/run/stream", {
      method: "POST",
      body: JSON.stringify({
        instruction: document.getElementById("instruction").value,
        diffText: document.getElementById("diffText").value || undefined,
      }),
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({}));
      if (res.status === 429 && err.code === "quota_exceeded") {
        metaEl.textContent = "Лимит исчерпан";
        textEl.innerHTML = `${escapeHtml(err.error)}<br><a class="btn" href="${err.upgradeUrl || "/neobrain/plans"}">Посмотреть тарифы</a>`;
        btn.disabled = false;
        btn.textContent = "Запустить";
        return;
      }
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const line = part.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;
        const event = JSON.parse(line.slice(6));
        if (event.type === "delta") {
          textEl.textContent += event.delta;
        } else if (event.type === "done") {
          metaEl.textContent =
            `Модель: ${event.model} · токены ${event.promptTokens}/${event.outputTokens} · ` +
            `стоимость ${event.costRub} ₽ ${event.cached ? "(из кэша, 0 ₽)" : ""}`;
        } else if (event.type === "error") {
          throw new Error(event.error);
        }
      }
    }
  } catch (err) {
    metaEl.textContent = "Ошибка";
    textEl.textContent = err.message || String(err);
  }
  btn.disabled = false;
  btn.textContent = "Запустить";
});
