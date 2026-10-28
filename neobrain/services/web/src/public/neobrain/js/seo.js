// SEO-аудит: ставим задачу и поллим статус, пока не completed.
document.getElementById("auditBtn")?.addEventListener("click", async () => {
  const urls = document.getElementById("urls").value.split("\n").map((s) => s.trim()).filter(Boolean);
  const msg = document.getElementById("auditMsg");
  const res = await nbFetch("/api/seo/audit", { method: "POST", body: JSON.stringify({ urls }) });
  const d = await res.json();
  if (!res.ok) { msg.textContent = d.error || JSON.stringify(d.details); return; }
  msg.textContent = `Задача ${d.task_id} запущена…`;
  pollTask("seo-audit", d.task_id);
});

async function pollTask(queue, id) {
  const box = document.getElementById("auditResult");
  const timer = setInterval(async () => {
    const res = await fetch(`/api/tasks/${queue}/${id}`);
    const s = await res.json();
    document.getElementById("auditMsg").textContent = `Статус: ${s.state} (${s.progress || 0}%)`;
    if (s.state === "completed") {
      clearInterval(timer);
      const rows = (s.result?.results || [])
        .map((r) => `<div class="card"><b>${escapeHtml(r.url)}</b> — HTTP ${r.status}
          <br>title: ${escapeHtml(r.title || "—")}<br>issues: ${escapeHtml((r.issues || []).join(", ") || "нет")}</div>`)
        .join("");
      box.innerHTML = `<p>Готово. С проблемами: ${escapeHtml(String(s.result?.summary?.withIssues ?? ""))}/${escapeHtml(String(s.result?.summary?.total ?? ""))}</p>` + rows;

      // Результат сохранён в БД (worker пишет SeoAuditReport) — показываем
      // ссылку на PDF сразу и обновляем список «Мои отчёты».
      const note = document.getElementById("auditPdfNote");
      const link = document.getElementById("auditPdfLink");
      if (note && link && s.result?.reportId) {
        link.href = `/api/seo/reports/${encodeURIComponent(s.result.reportId)}/pdf`;
        note.hidden = false;
      }
      loadSeoReports();
    }
    if (s.state === "failed" || s.state === "not_found") clearInterval(timer);
  }, 1000);
}

// История сохранённых отчётов аудита + кнопка «Скачать PDF».
async function loadSeoReports() {
  const box = document.getElementById("seoReportsBox");
  if (!box) return;
  try {
    const res = await nbFetch("/api/seo/reports");
    const d = await res.json();
    if (!d.ok || !d.reports || !d.reports.length) {
      box.innerHTML = '<div class="empty-state" style="padding:24px"><div class="es-icon">🔍</div><h3>Отчётов пока нет</h3><p>Запустите аудит выше — результат появится здесь.</p></div>';
      return;
    }
    box.innerHTML = d.reports.map((r) => {
      const date = new Date(r.createdAt).toLocaleString("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
      const meta = [
        date,
        r.title ? r.title : null,
        r.urlCount ? `${r.urlCount} стр.` : null,
        r.project ? r.project : null,
      ].filter(Boolean).map(escapeHtml).join(" · ");
      return '<div class="card" style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap">' +
        '<div><p class="muted tiny">' + meta + "</p>" +
        '<p style="margin:4px 0">С проблемами: <b>' + escapeHtml(String(r.withIssues ?? 0)) + "</b> / " + escapeHtml(String(r.urlCount ?? 0)) +
        (r.clean ? ' · без замечаний: <b>' + escapeHtml(String(r.clean)) + "</b>" : "") + "</p></div>" +
        '<a class="btn-ghost" href="/api/seo/reports/' + encodeURIComponent(r.id) + '/pdf" target="_blank" rel="noopener">📄 Скачать PDF</a>' +
        "</div>";
    }).join("");
  } catch {
    box.innerHTML = '<p class="muted">Не удалось загрузить отчёты.</p>';
  }
}

// Подгружаем историю отчётов при открытии страницы.
if (document.getElementById("seoReportsBox")) loadSeoReports();

document.getElementById("metaBtn")?.addEventListener("click", async () => {
  const res = await nbFetch("/api/seo/meta", {
    method: "POST",
    body: JSON.stringify({ text: document.getElementById("metaText").value }),
  });
  const d = await res.json();
  document.getElementById("metaResult").textContent = res.ok
    ? `${d.text}\n\n(модель ${d.model}, ${d.costRub} ₽${d.cached ? ", из кэша" : ""})`
    : d.error;
});
