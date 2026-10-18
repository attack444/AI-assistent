// IDE-Layout: Sidebar (История) и Preview
function esc(str) {
  if (!str) return "";
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

document.addEventListener("DOMContentLoaded", () => {
  initSidebar();
  initPreviewTabs();
  
  window.addEventListener("projectSelected", (e) => {
    loadProjectPreview(e.detail.id);
  });

  const refreshBtn = document.getElementById("ideRefreshHistoryBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", initSidebar);
});

async function initSidebar() {
  const list = document.getElementById("ideSidebarList");
  if (!list) return;

  list.innerHTML = '<div class="ide-history-empty">Загрузка...</div>';
  console.log("[ide-layout] Запрос истории...");

  try {
    const res = await fetch("/api/agent/tasks?limit=30", { cache: "no-store", headers: { "Accept": "application/json" } });
    console.log("[ide-layout] Статус ответа:", res.status);
    
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch (e) { throw new Error("JSON parse error: " + text.slice(0, 50)); }

    if (res.status === 401) {
      list.innerHTML = '<div class="ide-history-empty">Войдите, чтобы видеть историю</div>';
      return;
    }
    if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
    
    console.log("[ide-layout] Задач получено:", data.tasks ? data.tasks.length : 0);

    if (!data.tasks || data.tasks.length === 0) {
      list.innerHTML = '<div class="ide-history-empty">Пока нет задач</div>';
      return;
    }

    list.innerHTML = data.tasks.map(t => `
      <div class="ide-history-item" data-instruction="${esc(t.instruction)}" data-result="${esc(t.result)}">
        <div class="ide-history-item-title">${esc(t.instruction)}</div>
        <div class="ide-history-item-date">${new Date(t.createdAt).toLocaleDateString("ru-RU")}</div>
      </div>
    `).join("");

    list.querySelectorAll(".ide-history-item").forEach(el => {
      el.addEventListener("click", () => {
        list.querySelectorAll(".ide-history-item").forEach(i => i.classList.remove("active"));
        el.classList.add("active");
        if (window.loadChatFromHistory) {
          window.loadChatFromHistory(el.dataset.instruction, el.dataset.result);
        }
      });
    });
  } catch (e) {
    console.error("[ide-layout] Sidebar error:", e);
    list.innerHTML = `<div class="ide-history-empty" style="color:#ff8a80">Ошибка: ${esc(e.message)}</div>`;
  }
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
        frame.hidden = !frame.src;
        empty.hidden = !!frame.src;
        files.hidden = true;
      } else {
        frame.hidden = true;
        empty.hidden = true;
        files.hidden = false;
      }
    });
  });
}

let currentPreviewProjectId = null;

async function loadProjectPreview(projectId) {
  if (currentPreviewProjectId === projectId) return;
  currentPreviewProjectId = projectId;

  const frame = document.getElementById("idePreviewFrame");
  const files = document.getElementById("ideFilesTree");
  const empty = document.getElementById("idePreviewEmpty");

  if (!projectId) return;

  try {
    const res = await fetch(`/api/projects/${projectId}/status`);
    const d = await res.json();
    if (d.project && d.project.deployUrl) {
      frame.src = d.project.deployUrl;
      frame.hidden = false;
      empty.hidden = true;
    } else {
      frame.hidden = true;
      empty.hidden = false;
      empty.innerHTML = "⏳ Проект ещё не опубликован";
    }
  } catch (e) {}

  try {
    const res = await fetch(`/api/projects/${projectId}/files`);
    const d = await res.json();
    if (!d.tree || d.tree.length === 0) {
      files.innerHTML = '<div class="ide-history-empty">Файлов пока нет</div>';
    } else {
      files.innerHTML = d.tree.map(f => `<div class="ide-file-item">📄 ${esc(f.name || f.path)}</div>`).join("");
    }
  } catch (e) {}
}
