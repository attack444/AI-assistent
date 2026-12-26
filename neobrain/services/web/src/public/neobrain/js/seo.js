// SEO-аудит: один URL — синхронно (issues + «Исправить в IDE»), пакет — в фоне.
let lastSeoAudit = null;

function seoIssueContext(audit) {
  const issues = (audit && audit.issues) || [];
  const lines = issues
    .filter((i) => i && i.level !== "ok")
    .map((i) => `- [${i.level || "warn"}] ${i.message || ""}${i.hint ? " — " + i.hint : ""}`)
    .slice(0, 25);
  if (!lines.length) return "Проверь страницу " + (audit.url || "") + " и предложи улучшения SEO.";
  return `Исправь SEO-ошибки на странице ${audit.url}.\n\nНайдено:\n${lines.join("\n")}\n\nПокажи план и внеси изменения в проект.`;
}

function showSeoFix(audit) {
  lastSeoAudit = audit;
  const box = document.getElementById("seoFixBox");
  const hint = document.getElementById("seoFixHint");
  const btn = document.getElementById("seoFixBtn");
  if (!box) return;
  const issues = (audit && audit.issues) || [];
  const bad = issues.filter((i) => i && i.level !== "ok").length;
  box.hidden = false;
  if (hint) hint.textContent = bad ? `Найдено замечаний: ${bad}. Передайте контекст агенту.` : "Замечаний не найдено. Можно открыть IDE для проверки.";
  if (btn) btn.disabled = false;
}

function renderSingleAudit(result) {
  const box = document.getElementById("auditResult");
  const msg = document.getElementById("auditMsg");
  if (!box) return;
  const issues = result.issues || [];
  const bad = issues.filter((i) => i.level !== "ok");
  const rows = issues.map((i) => {
    const cls = i.level === "error" ? "color:#f87171" : i.level === "warn" ? "color:#fbbf24" : "color:#34d399";
    return `<div style="padding:7px 0;border-bottom:1px solid var(--line);font-size:.83rem">
      <span style="${cls};font-weight:700">${i.level === "error" ? "✗" : i.level === "warn" ? "!" : "✓"}</span>
      ${escapeHtml(i.message || "")}
      ${i.hint ? `<div class="hint" style="margin:3px 0 0">${escapeHtml(i.hint)}</div>` : ""}
    </div>`;
  }).join("");
  box.innerHTML = `<div class="card" style="text-align:left;padding:16px">
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
      <b>${escapeHtml(result.url)}</b>
      <span class="badge">оценка ${escapeHtml(String(result.score ?? "—"))}/100</span>
      <span class="hint">HTTP ${escapeHtml(String(result.status || 0))} · ${escapeHtml(String(result.ms || 0))} мс</span>
    </div>
    <div class="hint" style="margin-bottom:8px">Ошибок: ${result.counts?.error || 0} · предупреждений: ${result.counts?.warn || 0} · в норме: ${result.counts?.ok || 0}</div>
    ${rows || '<p class="hint">Проблем не найдено.</p>'}
  </div>`;
  if (msg) msg.textContent = bad.length ? `Найдено проблем: ${bad.length}` : "Проверка завершена, проблем не найдено.";
  showSeoFix({ url: result.url, issues });
  const note = document.getElementById("auditPdfNote");
  if (note) note.hidden = true;
}

async function auditSingle(url) {
  const msg = document.getElementById("auditMsg");
  const btn = document.getElementById("auditBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Проверяю…"; }
  try {
    const res = await nbFetch("/api/seo/audit-one", { method: "POST", body: JSON.stringify({ url }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || "Не удалось проверить URL");
    renderSingleAudit(d.result);
  } catch (e) {
    if (msg) msg.textContent = e.message || String(e);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "✦ Начать аудит"; }
  }
}

document.getElementById("auditBtn")?.addEventListener("click", async () => {
  const urls = document.getElementById("urls").value.split("\n").map((s) => s.trim()).filter(Boolean);
  const msg = document.getElementById("auditMsg");
  if (!urls.length) { if (msg) msg.textContent = "Укажите хотя бы один URL."; return; }
  if (urls.length === 1) return auditSingle(urls[0]);
  const box = document.getElementById("seoFixBox");
  if (box) box.hidden = true;
  const btn = document.getElementById("auditBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Запускаю…"; }
  try {
    const res = await nbFetch("/api/seo/audit", { method: "POST", body: JSON.stringify({ urls }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { if (msg) msg.textContent = d.error || JSON.stringify(d.details); return; }
    if (msg) msg.textContent = `Задача ${d.task_id} запущена…`;
    pollTask("seo-audit", d.task_id);
  } catch (e) {
    if (msg) msg.textContent = "Сервер недоступен. Проверьте соединение и попробуйте ещё раз.";
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "✦ Начать аудит"; }
  }
});

async function pollTask(queue, id) {
  const box = document.getElementById("auditResult");
  const msgEl = document.getElementById("auditMsg");
  const timer = setInterval(async () => {
    try {
      const res = await fetch(`/api/tasks/${queue}/${id}`);
      const s = await res.json().catch(() => ({}));
      if (msgEl) msgEl.textContent = `Статус: ${s.state || "?"} (${s.progress || 0}%)`;
      if (s.state === "completed") {
        clearInterval(timer);
      const rows = (s.result?.results || [])
        .map((r) => `<div class="card"><b>${escapeHtml(r.url)}</b> — HTTP ${r.status}
          <br>title: ${escapeHtml(r.title || "—")}<br>issues: ${escapeHtml((r.issues || []).join(", ") || "нет")}</div>`)
        .join("");
      box.innerHTML = `<p>Готово. С проблемами: ${escapeHtml(String(s.result?.summary?.withIssues ?? ""))}/${escapeHtml(String(s.result?.summary?.total ?? ""))}</p>` + rows;
      const batchIssues = [];
      (s.result?.results || []).forEach((r) => {
        (r.issues || []).forEach((msg) => batchIssues.push({ level: "warn", message: `${r.url}: ${msg}` }));
      });
      showSeoFix({ url: (s.result?.results || []).map((r) => r.url).join(", "), issues: batchIssues });

      const note = document.getElementById("auditPdfNote");
      const link = document.getElementById("auditPdfLink");
      if (note && link && s.result?.reportId) {
        link.href = `/api/seo/reports/${encodeURIComponent(s.result.reportId)}/pdf`;
        note.hidden = false;
      }
      loadSeoReports();
      }
      if (s.state === "failed" || s.state === "not_found") clearInterval(timer);
    } catch (e) {
      // Сеть оборвалась или ответ не JSON — молча ждём следующий тик поллинга.
    }
  }, 1000);
}

// «Исправить в IDE»: создаём проект под домен и AgentTask с найденными issues.
document.getElementById("seoFixBtn")?.addEventListener("click", async () => {
  const btn = document.getElementById("seoFixBtn");
  const hint = document.getElementById("seoFixHint");
  if (!lastSeoAudit) return;
  if (btn) { btn.disabled = true; btn.textContent = "Создаю задачу…"; }
  try {
    let host = "site";
    try { host = new URL(lastSeoAudit.url.split(",")[0].trim()).host; } catch (e) {}
    const projectRes = await nbFetch("/api/projects", { method: "POST", body: JSON.stringify({ name: `SEO: ${host}`.slice(0, 120), type: "static" }) });
    const projectData = await projectRes.json().catch(() => ({}));
    if (!projectRes.ok) throw new Error(projectData.error || "Не удалось создать проект");
    const instruction = seoIssueContext(lastSeoAudit);
    const taskRes = await nbFetch("/api/agent/tasks", { method: "POST", body: JSON.stringify({ instruction, mode: "build", project_context: projectData.project.id }) });
    const taskData = await taskRes.json().catch(() => ({}));
    if (!taskRes.ok) throw new Error(taskData.error || "Не удалось создать задачу");
    const qp = new URLSearchParams();
    qp.set("project", projectData.project.id);
    qp.set("task", taskData.task.id);
    window.location.href = "/neobrain/ide?" + qp.toString();
  } catch (e) {
    if (hint) hint.textContent = e.message || String(e);
    if (btn) { btn.disabled = false; btn.textContent = "Исправить в IDE →"; }
  }
});

// История сохранённых отчётов аудита + кнопка «Скачать PDF».
async function loadSeoReports() {
  const box = document.getElementById("seoReportsBox");
  if (!box) return;
  try {
    const res = await nbFetch("/api/seo/reports");
    const d = await res.json();
    const count = document.getElementById("seoHistoryCount");
    if (!d.ok || !d.reports || !d.reports.length) {
      if (count) count.textContent = "0 проверок";
      box.innerHTML = '<div class="empty-state" style="padding:24px"><div class="es-icon">🔍</div><h3>Отчётов пока нет</h3><p>Запустите аудит выше — результат появится здесь.</p></div>';
      return;
    }
    if (count) count.textContent = `${d.total ?? d.reports.length} проверок`;
    box.innerHTML = d.reports.map((r) => {
      const date = new Date(r.createdAt).toLocaleString("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
      const meta = [date, r.title ? r.title : null, r.urlCount ? `${r.urlCount} стр.` : null, r.project ? r.project : null].filter(Boolean).map(escapeHtml).join(" · ");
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

if (document.getElementById("seoReportsBox")) loadSeoReports();

document.getElementById("metaBtn")?.addEventListener("click", async () => {
  const btn = document.getElementById("metaBtn");
  const out = document.getElementById("metaResult");
  if (btn.disabled) return; // двойной клик = двойное списание
  btn.disabled = true;
  try {
    const res = await nbFetch("/api/seo/meta", { method: "POST", body: JSON.stringify({ text: document.getElementById("metaText").value }) });
    const d = await res.json().catch(() => ({}));
    out.textContent = res.ok
      ? `${d.text}\n\n(модель ${d.model}, ${d.costRub} ₽${d.cached ? ", из кэша" : ""})`
      : d.error || "Не удалось сгенерировать метатеги";
  } catch (e) {
    out.textContent = "Сервер недоступен. Проверьте соединение и попробуйте ещё раз.";
  } finally {
    btn.disabled = false;
  }
});
