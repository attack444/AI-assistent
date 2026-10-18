// =============================================================================
//  IDE-Layout: логика для Sidebar (история) и Preview (файлы + iframe)
// =============================================================================

// Локальная функция экранирования (если common.js ещё не загрузился)
function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

document.addEventListener("DOMContentLoaded", () => {
  initSidebar();
  initPreviewTabs();
  initProjectSelector(); // слушаем, когда выбран проект для превью
});

// ============================================================
// 1. Sidebar: История задач
// ============================================================
async function initSidebar() {
  const list = document.getElementById("ideSidebarList");
  if (!list) return;

  try {
    const res = await fetch("/api/agent/tasks?limit=30");
    if (!res.ok) throw new Error("Not authorized");
    const data = await res.json();
    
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

    // Клик по задаче — подставляем её в поле ввода
    list.querySelectorAll(".ide-history-item").forEach(el => {
      el.addEventListener("click", () => {
        const instruction = el.dataset.instruction;
        const result = el.dataset.result;
        if (window.loadChatFromHistory) {
          window.loadChatFromHistory(instruction, result);
        } else {
          // Fallback (если chat.js ещё не загрузился)
          const input = document.getElementById("instruction");
          if (input) input.value = instruction;
        }
      });
    });
  } catch (e) {
    list.innerHTML = '<div class="ide-history-empty">Войдите, чтобы видеть историю</div>';
  }
}

// ============================================================
// 2. Preview: Переключение вкладок
// ============================================================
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
        frame.hidden = false;
        files.hidden = true;
        empty.hidden = frame.src ? true : false;
      } else {
        frame.hidden = true;
        files.hidden = false;
        empty.hidden = true;
      }
    });
  });
}

// ============================================================
// 3. Preview: Загрузка файлов проекта
// ============================================================
let currentPreviewProjectId = null;

function loadProjectPreview(projectId) {
  if (currentPreviewProjectId === projectId) return;
  currentPreviewProjectId = projectId;

  const frame = document.getElementById("idePreviewFrame");
  const files = document.getElementById("ideFilesTree");
  const empty = document.getElementById("idePreviewEmpty");

  if (!projectId) {
    frame.hidden = true;
    files.hidden = true;
    empty.hidden = false;
    return;
  }

  // 1. Ставим iframe (если сайт опубликован, там будет URL)
  fetch(`/api/projects/${projectId}/status`)
    .then(r => r.json())
    .then(d => {
      if (d.project && d.project.deployUrl) {
        frame.src = d.project.deployUrl;
        frame.hidden = false;
        empty.hidden = true;
      } else {
        frame.hidden = true;
        empty.hidden = false;
        empty.innerHTML = "⏳ Проект ещё не опубликован";
      }
    })
    .catch(() => {});

  // 2. Загружаем список файлов
  fetch(`/api/projects/${projectId}/files`)
    .then(r => r.json())
    .then(d => {
      if (!d.tree || d.tree.length === 0) {
        files.innerHTML = '<div class="ide-history-empty">Файлов пока нет</div>';
        return;
      }
      files.innerHTML = d.tree.map(f => `
        <div class="ide-file-item">📄 ${esc(f.name || f.path)}</div>
      `).join("");
    })
    .catch(() => {});
}

// ============================================================
// 4. Следим за тем, какой проект выбран в чате
// ============================================================
function initProjectSelector() {
  // В chat.js есть глобальная переменная attachedProjectId.
  // Используем MutationObserver или периодическую проверку.
  setInterval(() => {
    if (window.attachedProjectId && window.attachedProjectId !== currentPreviewProjectId) {
      loadProjectPreview(window.attachedProjectId);
    }
  }, 1000);
}
