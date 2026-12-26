// Проекты: Figma v2. Реальные данные из /api/projects; создание, импорт-заготовка,
// шаблоны-заготовки, поиск/сортировка, IDE/превью/ZIP/память/откат/удаление.
(function () {
  "use strict";

  const listEl = document.getElementById("projectList");
  const tabs = Array.from(document.querySelectorAll("[data-project-tab]"));
  const projectsPanel = document.getElementById("projectsPanel");
  const templatesPanel = document.getElementById("templatesPanel");
  const toolbar = document.getElementById("projectsToolbar");
  const searchInput = document.getElementById("projectSearch");
  const sortSelect = document.getElementById("projectSort");
  const projectTabCount = document.getElementById("projectTabCount");
  const projectHeadCount = document.getElementById("projectHeadCount");
  const projectHeadSort = document.getElementById("projectHeadSort");
  const createModal = document.getElementById("createProjectModal");
  const createForm = document.getElementById("projectForm");
  const createName = createForm ? createForm.querySelector('input[name="name"]') : null;
  const createBtn = document.getElementById("createProjectBtn");
  const createMsg = document.getElementById("createMsg");
  const memoryModal = document.getElementById("memoryModal");
  const memoryList = document.getElementById("memoryList");
  const memoryClose = document.getElementById("memoryCloseBtn");
  const importForm = document.getElementById("importForm");
  const importMsg = document.getElementById("importMsg");

  let projects = [];
  let query = "";
  let sort = "new";
  let pendingTemplate = null;

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch { return ""; }
  }

  function visibleProjects() {
    let out = projects.slice();
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      out = out.filter((p) => String(p.name || "").toLowerCase().includes(q));
    }
    out.sort((a, b) => {
      if (sort === "name") return String(a.name || "").localeCompare(String(b.name || ""), "ru");
      const da = new Date(a.createdAt || 0).getTime();
      const db = new Date(b.createdAt || 0).getTime();
      return sort === "old" ? da - db : db - da;
    });
    return out;
  }

  function rowHtml(p) {
    const id = encodeURIComponent(p.id);
    const canEdit = ["owner", "admin", "editor"].includes(p.role || "owner");
    const canAdmin = ["owner", "admin"].includes(p.role || "owner");
    return `<div class="proj-row" data-id="${p.id}">
      <div class="proj-main">
        <div class="proj-name-wrap"><span class="proj-name">${escapeHtml(p.name)}</span><span class="nb-badge">${p.type === "dynamic" ? "dynamic" : "static"}</span></div>
        <div class="proj-sub"><span class="proj-time">создан ${escapeHtml(fmtDate(p.createdAt))}</span>${p.role && p.role !== "owner" ? `<span class="nb-muted"> · ${p.role}</span>` : ""}</div>
      </div>
      <div class="proj-actions">
        <a class="nb-btn nb-btn--sm" href="/neobrain/ide?project=${id}">Открыть IDE →</a>
        <details class="proj-more">
          <summary class="proj-more-summary" title="Дополнительные действия" aria-label="Дополнительные действия">⋯</summary>
          <div class="proj-more-menu">
            <a class="btn-ghost" href="/p/${id}/" target="_blank" rel="noopener">Превью</a>
            <a class="btn-ghost" href="/api/projects/${id}/export">Скачать ZIP</a>
            <a class="btn-ghost" href="/api/projects/${id}/export-git">Скачать Git bundle</a>
            <a class="btn-ghost" href="/neobrain/ide?project=${id}&history=1">История</a>
            ${canAdmin ? `<button class="btn-ghost share-btn" type="button" data-id="${p.id}" data-name="${escapeHtml(p.name)}">🔗 Ссылка для клиента</button>` : ""}
            ${canAdmin ? `<button class="btn-ghost unshare-btn" type="button" data-id="${p.id}">Отозвать ссылку</button>` : ""}
            ${canEdit ? `<button class="btn-ghost memory-btn" type="button" data-id="${p.id}" data-name="${escapeHtml(p.name)}">Память</button>` : ""}
            ${canEdit ? `<button class="btn-ghost rollback-btn" type="button" data-id="${p.id}">Откатить</button>` : ""}
            ${canAdmin ? `<button class="btn-danger delete-btn" type="button" data-id="${p.id}" data-name="${escapeHtml(p.name)}">Удалить</button>` : ""}
          </div>
        </details>
      </div>
    </div>`;
  }

  function emptyHtml() {
    return `<div class="nb-project-empty" style="padding:44px 18px">
      <span class="nb-icon-box" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 5v14M5 12h14"/></svg></span>
      <h3>Здесь начнётся ваш первый проект</h3>
      <p>Создайте пустой проект, выберите шаблон или импортируйте репозиторий. Ваш код будет доступен в NeoBrain IDE.</p>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        <button class="nb-btn nb-btn--sm js-create" type="button">+ Создать проект</button>
        <a class="nb-btn nb-btn--ghost nb-btn--sm" href="#importProject">Импорт из Git</a>
      </div>
    </div>`;
  }

  function render() {
    if (!listEl) return;
    const items = visibleProjects();
    projectTabCount.textContent = String(projects.length);
    projectHeadCount.textContent = projects.length + " " + (projects.length === 1 ? "проект" : "проектов");
    projectHeadSort.textContent = sort === "name" ? "По имени" : sort === "old" ? "Сначала старые" : "По дате создания";
    if (!projects.length) {
      listEl.innerHTML = emptyHtml();
      return;
    }
    if (!items.length) {
      listEl.innerHTML = '<div class="nb-table-empty">По запросу ничего не найдено</div>';
      return;
    }
    listEl.innerHTML = items.map(rowHtml).join("");
    bindRowActions();
  }

  async function loadProjects() {
    if (!listEl) return;
    try {
      const res = await fetch("/api/projects");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      projects = Array.isArray(data.projects) ? data.projects : [];
      render();
    } catch (e) {
      listEl.innerHTML = `<div class="nb-table-empty">Не удалось загрузить проекты: ${escapeHtml(e.message)}</div>`;
    }
  }

  function openCreate(name) {
    if (!createModal) return;
    if (createMsg) createMsg.textContent = "";
    if (createName) {
      createName.value = name || "";
      setTimeout(() => createName.focus(), 40);
    }
    createModal.hidden = false;
  }
  function closeCreate() { if (createModal) createModal.hidden = true; }

  function bindCreate() {
    document.addEventListener("click", (e) => {
      const create = e.target.closest("#openCreateModal, .js-create");
      if (create) { e.preventDefault(); pendingTemplate = null; openCreate(""); }
    });
    document.getElementById("closeCreateModal")?.addEventListener("click", closeCreate);
    createModal?.addEventListener("click", (e) => { if (e.target === createModal) closeCreate(); });
    document.querySelectorAll("[data-template-name]").forEach((btn) => {
      btn.addEventListener("click", () => {
        pendingTemplate = { key: btn.dataset.template || "", name: btn.dataset.templateName, type: btn.dataset.templateType || "static" };
        openCreate(pendingTemplate.name);
      });
    });
    createForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = createName ? createName.value.trim() : "";
      if (!name) { if (createMsg) createMsg.textContent = "Введите название проекта"; return; }
      if (createBtn) { createBtn.disabled = true; createBtn.textContent = "Создаю…"; }
      if (window.NProgress) window.NProgress.start();
      try {
        const body = { name, type: pendingTemplate ? pendingTemplate.type : "static" };
        const wsEl = document.getElementById("projectWorkspace");
        if (wsEl && wsEl.value) body.workspaceId = wsEl.value;
        if (pendingTemplate && pendingTemplate.key) body.template = pendingTemplate.key;
        const res = await nbFetch("/api/projects", { method: "POST", body: JSON.stringify(body) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось создать проект");
        window.location.href = "/neobrain/ide?project=" + encodeURIComponent(d.project.id);
      } catch (err) {
        if (window.NProgress) window.NProgress.done();
        if (createMsg) createMsg.textContent = err.message || String(err);
        if (createBtn) { createBtn.disabled = false; createBtn.textContent = "Создать проект →"; }
      }
    });
  }

  function bindTabs() {
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => t.classList.toggle("is-active", t === tab));
        const isTemplates = tab.dataset.projectTab === "templates";
        if (projectsPanel) projectsPanel.hidden = isTemplates;
        if (templatesPanel) templatesPanel.hidden = !isTemplates;
        if (toolbar) toolbar.style.visibility = isTemplates ? "hidden" : "";
      });
    });
  }

  function bindToolbar() {
    searchInput?.addEventListener("input", () => { query = searchInput.value; render(); });
    sortSelect?.addEventListener("change", () => { sort = sortSelect.value; render(); });
  }

  function bindImport() {
    importForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const repoUrl = document.getElementById("importRepoUrl")?.value.trim();
      const name = document.getElementById("importProjectName")?.value.trim() || "Импортированный проект";
      if (!repoUrl) { if (importMsg) importMsg.textContent = "Укажите URL Git-репозитория"; return; }
      if (importMsg) importMsg.textContent = "Создаю…";
      if (window.NProgress) window.NProgress.start();
      try {
        const workspaceId = document.getElementById("importWorkspace")?.value || "";
        const res = await nbFetch("/api/projects", { method: "POST", body: JSON.stringify({ name, repoUrl, type: "static", workspaceId }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось импортировать");
        window.location.href = "/neobrain/ide?project=" + encodeURIComponent(d.project.id);
      } catch (err) {
        if (window.NProgress) window.NProgress.done();
        if (importMsg) importMsg.textContent = err.message || String(err);
      }
    });
  }

  async function openMemory(id) {
    if (!memoryModal || !memoryList) return;
    memoryList.innerHTML = '<p class="nb-hint">Загрузка…</p>';
    memoryModal.hidden = false;
    try {
      const res = await fetch("/api/projects/" + encodeURIComponent(id) + "/memory");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Ошибка загрузки");
      const list = data.memories || [];
      if (!list.length) {
        memoryList.innerHTML = '<p class="nb-hint">Пока ничего не запомнено. Агент добавит факты, когда вы расскажете о дизайне или правилах проекта.</p>';
        return;
      }
      memoryList.innerHTML = list.map((m) => `<div class="mem-row" style="display:flex;justify-content:space-between;gap:10px;padding:11px 0;border-bottom:1px solid var(--line)">
        <div><div style="font-size:12.5px;color:var(--ink)">${escapeHtml(m.content)}</div><div class="nb-hint" style="margin-top:3px">${escapeHtml(m.category || "fact")} · ${escapeHtml(fmtDate(m.createdAt))}</div></div>
        <button class="btn-ghost del-mem-btn" type="button" data-memid="${m.id}" data-projid="${id}" aria-label="Удалить факт">✕</button>
      </div>`).join("");
      memoryList.querySelectorAll(".del-mem-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!confirm("Удалить этот факт из памяти?")) return;
          btn.disabled = true;
          try {
            const del = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.projid)}/memory/${encodeURIComponent(btn.dataset.memid)}`, { method: "DELETE" });
            if (!del.ok) throw new Error("Не удалось удалить");
            btn.closest(".mem-row")?.remove();
          } catch (err) { if (window.showToast) showToast(err.message, "error"); btn.disabled = false; }
        });
      });
    } catch (err) {
      memoryList.innerHTML = `<p class="nb-hint">${escapeHtml(err.message)}</p>`;
    }
  }

  function bindRowActions() {
    listEl.querySelectorAll(".memory-btn").forEach((btn) => btn.addEventListener("click", () => openMemory(btn.dataset.id)));
    // Шеринг-ссылка: создаём (новая заменяет старую) и копируем в буфер.
    listEl.querySelectorAll(".share-btn").forEach((btn) => btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.id)}/share-link`, { method: "POST", body: "{}" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось создать ссылку");
        const full = location.origin + d.url;
        const copied = await navigator.clipboard.writeText(full).then(() => true).catch(() => false);
        if (window.showToast) showToast(copied ? "Ссылка скопирована в буфер" : "Ссылка: " + full, copied ? "success" : "info");
      } catch (err) { if (window.showToast) showToast(err.message || String(err), "error"); }
      finally { btn.disabled = false; }
    }));
    listEl.querySelectorAll(".unshare-btn").forEach((btn) => btn.addEventListener("click", async () => {
      if (!confirm("Отозвать ссылку для клиента? Старая ссылка перестанет работать.")) return;
      btn.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.id)}/share-link`, { method: "DELETE" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось отозвать");
        if (window.showToast) showToast("Ссылка отозвана", "success");
      } catch (err) { if (window.showToast) showToast(err.message || String(err), "error"); btn.disabled = false; }
    }));
    listEl.querySelectorAll(".rollback-btn").forEach((btn) => btn.addEventListener("click", async () => {
      if (!confirm("Откатить последнее изменение? Текущая версия файлов будет заменена предыдущей.")) return;
      btn.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.id)}/rollback`, { method: "POST" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось откатить");
        if (window.showToast) showToast("Откат выполнен", "success");
        await loadProjects();
      } catch (err) { if (window.showToast) showToast(err.message, "error"); btn.disabled = false; }
    }));
    listEl.querySelectorAll(".delete-btn").forEach((btn) => btn.addEventListener("click", async () => {
      if (!confirm(`Удалить проект «${btn.dataset.name}»? Файлы и история будут удалены.`)) return;
      btn.disabled = true;
      try {
        const res = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.id)}`, { method: "DELETE" });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось удалить");
        await loadProjects();
      } catch (err) { if (window.showToast) showToast(err.message, "error"); btn.disabled = false; }
    }));
  }

  function bindZipImport() {
    const btn = document.getElementById("importZipBtn");
    const input = document.getElementById("zipFile");
    if (!btn || !input) return;
    btn.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      btn.disabled = true;
      btn.textContent = "Загружаю…";
      try {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("name", file.name.replace(/\.zip$/i, ""));
        const ws = document.getElementById("zipWorkspace")?.value || "";
        if (ws) fd.append("workspaceId", ws);
        const res = await fetch("/api/projects/import-zip", {
          method: "POST",
          headers: { "X-CSRF-Token": getCookie("csrf") || "" },
          body: fd,
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось импортировать ZIP");
        window.location.href = "/neobrain/ide?project=" + encodeURIComponent(d.project.id);
      } catch (err) {
        if (window.showToast) showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Импорт ZIP";
        input.value = "";
      }
    });
  }

  function init() {
    memoryClose?.addEventListener("click", () => { if (memoryModal) memoryModal.hidden = true; });
    memoryModal?.addEventListener("click", (e) => { if (e.target === memoryModal) memoryModal.hidden = true; });
    bindCreate();
    bindTabs();
    bindToolbar();
    bindImport();
    bindZipImport();
    loadProjects();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
