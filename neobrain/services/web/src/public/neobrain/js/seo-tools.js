// SEO-инструменты: быстрая проверка, UTM, OG, длина мета, ИИ-мета.
(function () {
  const quickBtn = document.getElementById("quickCheckBtn");
  const quickUrl = document.getElementById("quickUrl");
  const quickResult = document.getElementById("quickResult");

  quickBtn?.addEventListener("click", async () => {
    const url = quickUrl?.value?.trim();
    if (!url) return;
    quickBtn.disabled = true;
    quickBtn.textContent = "Проверяем…";
    quickResult.hidden = false;
    quickResult.innerHTML = '<p class="hint">Загрузка…</p>';
    try {
      const res = await fetch("/api/seo/quick-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const d = await res.json();
      if (!res.ok) {
        quickResult.innerHTML = `<p class="msg err">${d.error || "Ошибка"}</p>`;
        return;
      }
      const issues = (d.issues || []).map((i) => `<li>${escapeHtml(i)}</li>`).join("") || "<li>Критичных проблем не найдено</li>";
      quickResult.innerHTML = `
        <p><strong>HTTP ${d.status}</strong> · ${d.ms} ms</p>
        <p><b>Title</b> (${(d.title || "").length}): ${escapeHtml(d.title || "—")}</p>
        <p><b>Description</b> (${(d.description || "").length}): ${escapeHtml(d.description || "—")}</p>
        <p><b>H1</b>: ${escapeHtml(d.h1 || "—")}</p>
        <p><b>Canonical</b>: ${escapeHtml(d.canonical || "—")}</p>
        <ul>${issues}</ul>
        <p class="hint">Полный аудит списка URL — в <a href="/neobrain/seo">пакетном аудите</a>.</p>`;
    } catch {
      quickResult.innerHTML = "<p class=\"msg err\">Не удалось проверить URL</p>";
    } finally {
      quickBtn.disabled = false;
      quickBtn.textContent = "Проверить";
    }
  });

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateLen(input, hintEl, max, good) {
    const n = (input?.value || "").length;
    if (!hintEl) return;
    hintEl.textContent = `${n} / ${max}`;
    hintEl.classList.toggle("ok", n > 0 && n <= good);
    hintEl.classList.toggle("warn", n > good);
  }

  const titleInput = document.getElementById("metaTitleInput");
  const descInput = document.getElementById("metaDescInput");
  titleInput?.addEventListener("input", () => updateLen(titleInput, document.getElementById("titleLenHint"), 60, 60));
  descInput?.addEventListener("input", () => updateLen(descInput, document.getElementById("descLenHint"), 160, 160));

  document.getElementById("ogGenBtn")?.addEventListener("click", () => {
    const t = document.getElementById("ogTitle")?.value || "";
    const d = document.getElementById("ogDesc")?.value || "";
    const img = document.getElementById("ogImage")?.value || "";
    const u = document.getElementById("ogUrl")?.value || "";
    const lines = [
      `<meta property="og:type" content="website">`,
      t ? `<meta property="og:title" content="${t.replace(/"/g, "&quot;")}">` : "",
      d ? `<meta property="og:description" content="${d.replace(/"/g, "&quot;")}">` : "",
      img ? `<meta property="og:image" content="${img}">` : "",
      u ? `<meta property="og:url" content="${u}">` : "",
      `<meta property="og:locale" content="ru_RU">`,
    ].filter(Boolean);
    document.getElementById("ogOutput").textContent = lines.join("\n");
  });

  document.getElementById("utmBtn")?.addEventListener("click", () => {
    const base = document.getElementById("utmBase")?.value?.trim();
    if (!base) return;
    const params = new URLSearchParams();
    const s = document.getElementById("utmSource")?.value?.trim();
    const m = document.getElementById("utmMedium")?.value?.trim();
    const c = document.getElementById("utmCampaign")?.value?.trim();
    if (s) params.set("utm_source", s);
    if (m) params.set("utm_medium", m);
    if (c) params.set("utm_campaign", c);
    const q = params.toString();
    const out = q ? `${base}${base.includes("?") ? "&" : "?"}${q}` : base;
    const el = document.getElementById("utmOut");
    if (el) {
      el.textContent = out;
      el.innerHTML = `<a href="${out}" target="_blank" rel="noopener">${out}</a>`;
    }
  });

  document.getElementById("aiMetaBtn")?.addEventListener("click", async () => {
    const text = document.getElementById("aiMetaText")?.value?.trim();
    const pre = document.getElementById("aiMetaResult");
    if (!text || !pre) return;
    pre.textContent = "Генерация…";
    const res = await nbFetch("/api/seo/meta", { method: "POST", body: JSON.stringify({ text }) });
    const d = await res.json();
    pre.textContent = res.ok ? d.text || JSON.stringify(d) : d.error || "Ошибка";
  });
})();
