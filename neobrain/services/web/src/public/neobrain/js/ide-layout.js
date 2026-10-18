// IDE-Layout: Sidebar (История) и Preview
function esc(str) {
  if (!str) return "";
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

document.addEventListener("DOMContentLoaded", () => {
  initMobileTabs();
  initSidebar();
  initPreviewTabs();
  
  const newChatBtn = document.getElementById("ideNewChatBtn");
  if (newChatBtn) {
    newChatBtn.addEventListener("click", () => {
      if (window.clearChatApp) window.clearChatApp();
      document.querySelectorAll(".ide-history-item").forEach(i => i.classList.remove("active"));
    });
  }
  
  window.addEventListener("projectSelected", (e) => {
    loadProjectPreview(e.detail.id);
  });

  const refreshBtn = document.getElementById("ideRefreshHistoryBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", initSidebar);
});


function initMobileTabs() {
  const tabs = document.querySelectorAll("#ideMobileTabs button");
  const layout = document.querySelector(".ide-layout");
  if (!tabs.length || !layout) return;

  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      
      layout.classList.remove("show-sidebar", "show-preview");
      const target = tab.dataset.target;
      if (target === "sidebar") layout.classList.add("show-sidebar");
      if (target === "preview") layout.classList.add("show-preview");
    });
  });
}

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

    // Группируем по датам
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
      // Клик по кнопке удаления
      const delBtn = el.querySelector(".ide-history-del");
      if (delBtn) {
        delBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          if (!confirm("Удалить эту задачу из истории?")) return;
          try {
            const r = await fetch(`/api/agent/tasks/${delBtn.dataset.id}`, { method: "DELETE" });
            if (r.ok) el.remove();
            else alert("Не удалось удалить задачу");
          } catch (err) { alert("Ошибка: " + err.message); }
        });
      }
      
      // Клик по самому элементу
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
    
    // Показываем название проекта в шапке
    if (d.project && titleBar) {
      titleBar.style.display = "flex";
      titleBar.innerHTML = `<span>📁 ${esc(d.project.name)}</span><button id="ideClosePreviewBtn" title="Закрыть">✕</button>`;
      document.getElementById("ideClosePreviewBtn").addEventListener("click", () => {
        frame.src = "about:blank";
        frame.hidden = true;
        files.innerHTML = "";
        titleBar.style.display = "none";
        empty.hidden = false;
        empty.innerHTML = "Превью появится после выбора проекта";
        currentPreviewProjectId = null;
      });
    }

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
      files.innerHTML = d.tree.map(f => `<div class="ide-file-item" data-path="${esc(f.path)}">📄 ${esc(f.name || f.path)}</div>`).join("");
      
      // Обработчик клика по файлу
      files.querySelectorAll(".ide-file-item").forEach(el => {
        el.addEventListener("click", async () => {
          files.querySelectorAll(".ide-file-item").forEach(i => i.classList.remove("active"));
          el.classList.add("active");
          
          const path = el.dataset.path;
          try {
            const res = await fetch(`/api/projects/${projectId}/file?path=${encodeURIComponent(path)}`);
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            
            // Показываем код вместо дерева
            const ext = path.split('.').pop().toLowerCase();
            const lang = ext === 'js' ? 'javascript' : ext;
            
            files.innerHTML = `
              <div style="padding: 10px; border-bottom: 1px solid #2a3142; display: flex; justify-content: space-between; align-items: center; background: #1a1f2e">
                <span style="font-weight: bold; color: #7fe1f4">${esc(path)}</span>
                <button id="ideBackToFilesBtn" class="btn-ghost" style="padding: 2px 8px; font-size: 0.8rem">← Назад к файлам</button>
              </div>
              <pre class="md-code" style="margin:0; border-radius:0; flex:1; overflow:auto; height:calc(100% - 41px);"><code class="language-${lang}">${esc(d.content)}</code></pre>
            `;
            
            if (window.Prism) Prism.highlightAllUnder(files);
            
            document.getElementById("ideBackToFilesBtn").addEventListener("click", () => {
              loadProjectPreview(projectId, true); // force reload files
            });
            
          } catch (e) {
            alert("Ошибка загрузки файла: " + e.message);
          }
        });
      });
    }
  } catch (e) {}
}
