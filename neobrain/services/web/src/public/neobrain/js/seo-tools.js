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
      const res = await nbFetch("/api/seo/quick-check", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      const d = await res.json();
      if (!res.ok) {
        quickResult.innerHTML = `<p class="msg err">${escapeHtml(d.error || "Ошибка")}</p>`;
        return;
      }
      // Сайт недоступен — показываем ошибку, не дашборд
      if (d.status === 0 || !d.ok && d.error) {
        quickResult.innerHTML = `<div class="seo-issue seo-issue-error" style="padding:24px;">
          <div class="seo-issue-title" style="font-size:1.1rem;">❌ Не удалось проверить сайт</div>
          <div class="seo-issue-hint" style="margin-top:8px;">${escapeHtml(d.error || "Сайт не отвечает. Проверьте URL: возможно, опечатка или сайт закрыт от ботов.")}</div>
          <div class="seo-issue-hint" style="margin-top:8px;">URL: ${escapeHtml(d.url)}</div>
        </div>`;
        return;
      }
      
      // === Рендер нового комплексного дашборда ===
      const scoreColor = d.score >= 75 ? "#34d399" : d.score >= 50 ? "#f59e0b" : "#ef4444";
      const groupNames = { meta: "🏷️ Мета-теги", headings: "📑 Заголовки", social: "🌐 Соцсети (OG)", content: "📝 Контент", tech: "⚙️ Техничка" };
      
      let html = `<div class="seo-dashboard">
        <div class="seo-score-wrap">
          <div class="seo-score-circle" style="border-color:${scoreColor};color:${scoreColor};">
            <span class="seo-score-num">${d.score || 0}</span>
            <span class="seo-score-max">/100</span>
          </div>
          <div class="seo-score-text">
            <h3>Оценка: ${escapeHtml(d.grade || "—")}</h3>
            <p>Проблем: <b>${(d.counts && d.counts.error) || 0}</b> критичных, <b>${(d.counts && d.counts.warn) || 0}</b> предупреждений.</p>
            <p class="hint" style="font-size:0.85rem;margin-top:4px;">URL: ${escapeHtml(d.url)} (HTTP ${d.status} · ${d.ms} мс)</p>
          </div>
        </div>
        <div class="seo-categories">`;
      
      for (const [key, name] of Object.entries(groupNames)) {
        const cat = d.categories && d.categories[key];
        if (!cat) continue;
        const pColor = cat.pct >= 75 ? "#34d399" : cat.pct >= 50 ? "#f59e0b" : "#ef4444";
        html += `<div class="seo-cat">
          <div class="seo-cat-head"><span>${name}</span><span style="color:${pColor}">${cat.pct}%</span></div>
          <div class="seo-bar"><div class="seo-bar-fill" style="width:${cat.pct}%;background:${pColor}"></div></div>
          <div class="seo-cat-stats">
            ${cat.ok > 0 ? `<span style="color:#34d399">${cat.ok} ок</span>` : ""}
            ${cat.warn > 0 ? `<span style="color:#f59e0b">${cat.warn} предупр.</span>` : ""}
            ${cat.error > 0 ? `<span style="color:#ef4444">${cat.error} ошибок</span>` : ""}
          </div></div>`;
      }
      html += `</div><div class="seo-issues-list">`;
      
      const issuesArr = (d.issues || []).filter((i) => typeof i === "object" && i.level !== "ok");
      const sorted = issuesArr.sort((a, b) => {
        const w = { error: 0, warn: 1 };
        return (w[a.level] ?? 2) - (w[b.level] ?? 2);
      });
      
      if (!sorted.length) {
        html += `<div class="seo-issue" style="border-left-color:#34d399;background:rgba(52,211,153,0.1);text-align:center;padding:24px;"><h3 style="color:#34d399;margin:0;">🎉 Отлично! Серьёзных проблем не найдено.</h3></div>`;
      } else {
        for (const issue of sorted) {
          const icon = issue.level === "error" ? "❌" : "⚠️";
          html += `<div class="seo-issue seo-issue-${issue.level}">
            <div class="seo-issue-title">${icon} <b>${escapeHtml(issue.message)}</b></div>
            ${issue.hint ? `<div class="seo-issue-hint">${escapeHtml(issue.hint)}</div>` : ""}
          </div>`;
        }
      }
      html += `</div></div>`;
      quickResult.innerHTML = html;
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
      el.innerHTML = `<a href="${escapeHtml(out)}" target="_blank" rel="noopener">${escapeHtml(out)}</a>`;
    }
  });

  document.getElementById("aiMetaBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("aiMetaBtn");
    const text = document.getElementById("aiMetaText")?.value?.trim();
    const pre = document.getElementById("aiMetaResult");
    if (!text || !pre || btn.disabled) return;
    btn.disabled = true; // двойной клик = двойное списание
    pre.textContent = "Генерация…";
    try {
      const res = await nbFetch("/api/seo/meta", { method: "POST", body: JSON.stringify({ text }) });
      const d = await res.json().catch(() => ({}));
      pre.textContent = res.ok ? d.text || JSON.stringify(d) : d.error || "Ошибка";
    } catch (e) {
      pre.textContent = "Сервер недоступен. Проверьте соединение и попробуйте ещё раз.";
    } finally {
      btn.disabled = false;
    }
  });
})();
