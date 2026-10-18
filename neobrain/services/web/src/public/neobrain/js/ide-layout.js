function esc(str) {
  if (!str) return "";
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

document.addEventListener("DOMContentLoaded", () => {
  initSidebar();
  initPreviewTabs();
  
  const newChatBtn = document.getElementById("ideNewChatBtn");
  if (newChatBtn) newChatBtn.addEventListener("click", () => {
    if (window.clearChatApp) window.clearChatApp();
    document.querySelectorAll(".ide-history-item").forEach(i => i.classList.remove("active"));
  });

  const refreshBtn = document.getElementById("ideRefreshHistoryBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", initSidebar);
  
  window.addEventListener("projectSelected", (e) => loadProjectPreview(e.detail.id));
  window.addEventListener("refreshHistory", initSidebar);

  // Мобильные табы
  const tabs = document.querySelectorAll("#ideMobileTabs button");
  const layout = document.querySelector(".ide-layout");
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      layout.classList.remove("show-sidebar", "show-preview");
      if (tab.dataset.target === "sidebar") layout.classList.add("show-sidebar");
      if (tab.dataset.target === "preview") layout.classList.add("show-preview");
    });
  });
});

async function initSidebar() {
  const list = document.getElementById("ideSidebarList");
  if (!list) return;
  list.innerHTML = '<div class="ide-history-empty">Загрузка...</div>';

  try {
    const res = await fetch("/api/agent/tasks?limit=30", { cache: "no-store" });
    if (res.status === 401) { list.innerHTML = '<div class="ide-history-empty">Войдите, чтобы видеть историю</div>'; return; }
    const data = await res.json();
    if (!data.tasks || data.tasks.length === 0) { list.innerHTML = '<div class="ide-history-empty">Пока нет задач</div>'; return; }

    const groups = { "Сегодня": [], "Вчера": [], "Ранее": [] };
    const today = new Date().setHours(0,0,0,0);
    const yesterday = new Date(today - 86400000).getTime();

    data.tasks.forEach(t => {
      const d = new Date(t.createdAt).setHours(0,0,0,0);
      if (d === today) groups["Сегодня"].push(t);
      else if (d === yesterday) groups["Вчера"].push(t);
      else groups["Ранее"].push(t);
    });

    let html = "";
    for (const [label, items] of Object.entries(groups)) {
      if (items.length === 0) continue;
      html += `<div class="ide-history-group-title">${label}</div>`;
      html += items.map(t => `
        <div class="ide-history-item" data-id="${t.id}" data-instruction="${esc(t.instruction)}" data-result="${esc(t.result)}">
          <button class="ide-history-del" data-id="${t.id}" title="Удалить">✕</button>
          <div class="ide-history-item-title">${esc(t.instruction)}</div>
          <div class="ide-history-item-date">${new Date(t.createdAt).toLocaleTimeString("ru-RU", {hour: '2-digit', minute:'2-digit'})}</div>
        </div>
      `).join("");
    }
    list.innerHTML = html;

    list.querySelectorAll(".ide-history-item").forEach(el => {
      const delBtn = el.querySelector(".ide-history-del");
      if (delBtn) delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!confirm("Удалить эту задачу из истории?")) return;
        try {
          const r = await fetch(`/api/agent/tasks/${delBtn.dataset.id}`, { method: "DELETE" });
          if (r.ok) el.remove(); else alert("Не удалось удалить");
        } catch (err) { alert("Ошибка: " + err.message); }
      });
      
      el.addEventListener("click", () => {
        list.querySelectorAll(".ide-history-item").forEach(i => i.classList.remove("active"));
        el.classList.add("active");
        if (window.loadChatFromHistory) window.loadChatFromHistory(el.dataset.instruction, el.dataset.result);
      });
    });
  } catch (e) { list.innerHTML = `<div class="ide-history-empty" style="color:#ff8a80">Ошибка: ${esc(e.message)}</div>`; }
}

function initPreviewTabs() {
  const tabs = document.querySelectorAll(".ide-preview-tab");
  const frame = document.getElementById("idePreviewFrame");
  const files = document.getElementById("ideFilesTree");
  const empty = document.getElementById("idePreviewEmpty");

  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      if (tab.dataset.tab === "preview") {
        files.style.display = "none";
        if (frame.src && frame.src !== "about:blank" && !frame.src.endsWith("/")) { frame.style.display = "block"; empty.style.display = "none"; }
        else { frame.style.display = "none"; empty.style.display = "flex"; }
      } else {
        frame.style.display = "none"; empty.style.display = "none"; files.style.display = "block";
      }
    });
  });
}

let currentPreviewProjectId = null;

async function loadProjectPreview(projectId, forceReload = false) {
  if (currentPreviewProjectId === projectId && !forceReload) return;
  currentPreviewProjectId = projectId;
  const frame = document.getElementById("idePreviewFrame");
  const files = document.getElementById("ideFilesTree");
  const empty = document.getElementById("idePreviewEmpty");
  const titleBar = document.getElementById("idePreviewProjectTitle");
  if (!projectId) return;

  try {
    const res = await fetch(`/api/projects/${projectId}/status`);
    const d = await res.json();
    if (d.project && titleBar) {
      titleBar.style.display = "flex";
      titleBar.innerHTML = `<span>📁 ${esc(d.project.name)}</span><button id="ideClosePreviewBtn" title="Закрыть">✕</button>`;
      document.getElementById("ideClosePreviewBtn").addEventListener("click", () => {
        frame.src = "about:blank"; frame.hidden = true; files.innerHTML = ""; titleBar.style.display = "none";
        empty.hidden = false; empty.innerHTML = "Превью появится после выбора проекта"; currentPreviewProjectId = null;
      });
    }
    if (d.project && d.project.deployUrl) { frame.src = d.project.deployUrl; frame.hidden = false; empty.hidden = true; }
    else { frame.hidden = true; empty.hidden = false; empty.innerHTML = "⏳ Проект ещё не опубликован"; }
  } catch (e) {}

  try {
    const res = await fetch(`/api/projects/${projectId}/files`);
    const d = await res.json();
    if (!d.tree || d.tree.length === 0) { files.innerHTML = '<div class="ide-history-empty">Файлов пока нет</div>'; }
    else {
      files.innerHTML = d.tree.map(f => `<div class="ide-file-item" data-path="${esc(f.path)}">📄 ${esc(f.name || f.path)}</div>`).join("");
      files.querySelectorAll(".ide-file-item").forEach(el => {
        el.addEventListener("click", async () => {
          files.querySelectorAll(".ide-file-item").forEach(i => i.classList.remove("active"));
          el.classList.add("active");
          try {
            const r = await fetch(`/api/projects/${projectId}/file?path=${encodeURIComponent(el.dataset.path)}`);
            const fd = await r.json();
            if (!r.ok) throw new Error(fd.error);
            const lang = el.dataset.path.split('.').pop().toLowerCase();
            files.innerHTML = `
              <div style="padding:10px; border-bottom:1px solid #2a3142; display:flex; justify-content:space-between; align-items:center; background:#1a1f2e">
                <span style="font-weight:bold; color:#7fe1f4">${esc(el.dataset.path)}</span>
                <button id="ideBackToFilesBtn" class="btn-ghost" style="padding:2px 8px; font-size:0.8rem">← Назад</button>
              </div>
              <pre style="margin:0; padding:12px; overflow:auto; height:calc(100% - 41px); background:#0f1423"><code class="language-${lang}">${esc(fd.content)}</code></pre>`;
            if (window.Prism) Prism.highlightAllUnder(files);
            document.getElementById("ideBackToFilesBtn").addEventListener("click", () => loadProjectPreview(projectId, true));
          } catch (err) { alert("Ошибка загрузки: " + err.message); }
        });
      });
    }
  } catch (e) {}
}
