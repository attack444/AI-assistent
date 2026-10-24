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

  // Кнопка ⟳ — обновить iframe (перезагрузить src)
  const refreshBtn = document.getElementById("ideRefreshPreviewBtn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      if (!frame || !frame.src || frame.src === "about:blank") return;
      // frame.src может быть ОТНОСИТЕЛЬНЫМ (/p/<id>/) — new URL без базы
      // выбрасывает TypeError, и iframe не перезагружается. Всегда передаём
      // window.location.origin как базу — получаем абсолютный URL.
      try {
        const u = new URL(frame.src, window.location.origin);
        u.searchParams.set("_t", Date.now());
        frame.src = u.toString();
      } catch {
        // fallback: принудительно перезагрузить через about:blank
        const cur = frame.src;
        frame.src = "about:blank";
        setTimeout(() => { frame.src = cur; }, 50);
      }
    });
  }

  // Кнопка ↗ — открыть preview в новой вкладке
  const openBtn = document.getElementById("ideOpenInNewTabBtn");
  if (openBtn) {
    openBtn.addEventListener("click", () => {
      if (!frame || !frame.src || frame.src === "about:blank") return;
      // window.open с относительным URL иногда блокируется браузером (popup).
      // Явно строим абсолютный URL — надёжнее.
      try {
        const abs = new URL(frame.src, window.location.origin).toString();
        window.open(abs, "_blank", "noopener");
      } catch {
        window.open(frame.src, "_blank", "noopener");
      }
    });
  }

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
    // Для dynamic /p/<id>/ → 403 (nginx alias не видит index.html).
    // Правильный URL — поддомен (nginx proxy_pass → web → app-<id>:3000).
    let previewSrc = "";
    if (d.project) {
      if (d.project.type === "dynamic" && d.project.slug) {
        previewSrc = `https://${d.project.slug}.neobrain.site/`;
      } else if (d.project.deployUrl) {
        previewSrc = d.project.deployUrl;
      }
    }
    if (previewSrc) { frame.src = previewSrc; frame.hidden = false; empty.hidden = true; }
    else { frame.hidden = true; empty.hidden = false; empty.innerHTML = "⏳ Проект ещё не опубликован"; }
  } catch (e) {}

  try {
    const res = await fetch(`/api/projects/${projectId}/files`);
    const d = await res.json();
    if (!d.tree || d.tree.length === 0) {
      files.innerHTML = `
        <div style="padding:32px 20px;text-align:center;color:#8892b0">
          <div style="font-size:2.5rem;margin-bottom:12px;opacity:0.6">📁</div>
          <div style="font-size:0.95rem;font-weight:600;color:#e2e8f0;margin-bottom:8px">Проект пуст</div>
          <div style="font-size:0.8rem;line-height:1.6;max-width:240px;margin:0 auto">
            Загрузите <b>ZIP</b> через 🚀 или попросите агента написать код в чате
          </div>
        </div>`;
    }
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
            const modeMap = {
              js: "javascript", jsx: "javascript", ts: "javascript", tsx: "javascript",
              html: "htmlmixed", htm: "htmlmixed",
              css: "css", scss: "css",
              py: "python",
              json: { name: "javascript", json: true },
              md: "markdown", markdown: "markdown",
            };
            const cmMode = modeMap[lang] || null;

            files.innerHTML = `
              <div style="padding:8px 10px; border-bottom:1px solid #2a3142; display:flex; justify-content:space-between; align-items:center; background:#1a1f2e; gap:8px">
                <span style="font-weight:bold; color:#7fe1f4; font-size:0.85rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${esc(el.dataset.path)}</span>
                <div style="display:flex; gap:6px; flex-shrink:0">
                  <button id="ideEditBtn" class="btn-ghost" style="padding:4px 10px; font-size:0.8rem" title="Редактировать">✏️</button>
                  <button id="ideSaveBtn" class="btn-ghost" style="padding:4px 10px; font-size:0.8rem; display:none" title="Сохранить">💾</button>
                  <button id="ideBackToFilesBtn" class="btn-ghost" style="padding:4px 10px; font-size:0.8rem" title="Назад к файлам">←</button>
                </div>
              </div>
              <div id="ideEditorHost" style="height:calc(100% - 37px); overflow:hidden"></div>
              <div id="ideEditorStatus" style="position:absolute; bottom:6px; right:14px; font-size:0.75rem; color:#7fe1f4; padding:4px 10px; background:rgba(15,20,35,0.9); border-radius:6px; display:none"></div>
            `;

            const cm = CodeMirror(document.getElementById("ideEditorHost"), {
              value: fd.content,
              mode: cmMode,
              theme: "monokai",
              lineNumbers: true,
              readOnly: true,
              lineWrapping: false,
              indentUnit: 2,
              tabSize: 2,
            });
            setTimeout(() => cm.refresh(), 50);

            const editBtn = document.getElementById("ideEditBtn");
            const saveBtn = document.getElementById("ideSaveBtn");
            const statusEl = document.getElementById("ideEditorStatus");
            let isEditing = false;
            let originalContent = fd.content;

            editBtn.addEventListener("click", () => {
              isEditing = true;
              cm.setOption("readOnly", false);
              editBtn.style.display = "none";
              saveBtn.style.display = "inline-block";
              cm.focus();
            });

            saveBtn.addEventListener("click", async () => {
              saveBtn.disabled = true;
              saveBtn.textContent = "⏳";
              try {
                const content = cm.getValue();
                const r = await fetch(`/api/projects/${projectId}/file`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ path: el.dataset.path, content }),
                });
                const rd = await r.json();
                if (!r.ok) throw new Error(rd.error || "ошибка сохранения");
                originalContent = content;
                statusEl.textContent = "✓ Сохранено (" + rd.bytes + " б)";
                statusEl.style.color = "#7fe1f4";
                statusEl.style.display = "block";
                setTimeout(() => { statusEl.style.display = "none"; }, 2000);
                isEditing = false;
                cm.setOption("readOnly", true);
                saveBtn.style.display = "none";
                editBtn.style.display = "inline-block";
              } catch (err) {
                statusEl.textContent = "✗ " + err.message;
                statusEl.style.color = "#ff8a80";
                statusEl.style.display = "block";
                setTimeout(() => { statusEl.style.display = "none"; statusEl.style.color = "#7fe1f4"; }, 4000);
              } finally {
                saveBtn.disabled = false;
                saveBtn.textContent = "💾";
              }
            });

            document.getElementById("ideBackToFilesBtn").addEventListener("click", () => {
              if (isEditing && cm.getValue() !== originalContent) {
                if (!confirm("Есть несохранённые изменения. Выйти?")) return;
              }
              loadProjectPreview(projectId, true);
            });
          } catch (err) { alert("Ошибка загрузки: " + err.message); }
        });
      });
    }
  } catch (e) {}
}


// ============================================================
// IDE 3-колоночный layout (2026-10-24): drawer истории + закрытие.
// Кнопка «☰ История» открывает overlay, ✕ и клик по фону — закрывают.
// ============================================================
(function ideDrawerInit() {
  var sidebar = document.querySelector(".ide-sidebar");
  if (!sidebar) return;
  var openBtn = document.getElementById("ideHistoryBtn");
  var closeBtn = document.getElementById("ideHistoryCloseBtn");
  if (openBtn) {
    openBtn.addEventListener("click", function() { sidebar.classList.add("open"); });
  }
  if (closeBtn) {
    closeBtn.addEventListener("click", function() { sidebar.classList.remove("open"); });
  }
  // Клик по ссылке истории — закрываем drawer (чтобы не висел поверх чата)
  document.addEventListener("click", function(e) {
    if (!sidebar.classList.contains("open")) return;
    if (e.target.closest(".ide-history-item") && !e.target.closest(".ide-history-del")) {
      sidebar.classList.remove("open");
    }
  });
})();
