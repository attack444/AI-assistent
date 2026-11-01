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

  // ДЕТЕРМИНИРОВАННЫЙ ЗАХВАТ ПРОЕКТА (2026-10-31).
  // Раньше проект применялся инлайновым скриптом из шаблона и через
  // applyUrlContext в chat.js — оба пути подводили: страница отдавалась без
  // нужного скрипта, и IDE оставалась с «Проект не выбран», пустым проводником
  // и недоступным редактором. Здесь берём id из URL/глобала при инициализации
  // этого файла — он статический и кэш сбрасывается версией в подключении.
  (function bootProject() {
    function pid() {
      try {
        var q = new URLSearchParams(location.search).get("project");
        return q || window.attachedProjectId || window.__ideActiveProjectId || "";
      } catch (e) { return ""; }
    }
    async function apply() {
      var wanted = pid();
      if (!wanted) return;
      var id = wanted;
      // Проект из URL проверяем по списку своих проектов: ссылка на удалённый
      // проект не должна оставлять IDE в «Проект не выбран». Если такого нет —
      // открываем первый доступный и правим URL, чтобы F5 не возвращал ошибку.
      try {
        var res = await fetch("/api/projects");
        if (res.ok) {
          var data = await res.json();
          var projects = (data && data.projects) || [];
          var proj = projects.find(function (p) { return p.id === wanted; }) || projects[0];
          if (!proj) return; // проектов нет — оставляем пустое состояние
          if (proj.id !== wanted) {
            try {
              var u = new URL(location.href);
              u.searchParams.set("project", proj.id);
              history.replaceState(null, "", u);
            } catch (e) { /* ignore */ }
          }
          id = proj.id;
        }
      } catch (e) { /* сеть — ниже попробуем открыть как есть */ }
      if (window.__ideActiveProjectId === id && currentPreviewProjectId === id) return;
      window.__ideActiveProjectId = id;
      window.attachedProjectId = id;
      var chip = document.querySelector(".ide-project");
      if (chip) {
        chip.classList.add("has-project");
        var t = chip.textContent.trim();
        if (!t || t.indexOf("не выбран") !== -1) chip.textContent = "Проект загружается…";
      }
      if (typeof window.loadProjectPreview === "function") window.loadProjectPreview(id, true);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { setTimeout(apply, 350); });
    } else {
      setTimeout(apply, 350);
    }
    window.addEventListener("load", function () { setTimeout(apply, 600); });
  })();

  document.querySelectorAll("[data-pick-project]").forEach((b) => {
    b.addEventListener("click", () => {
      const attach = document.getElementById("attachBtn");
      if (attach) attach.click();
    });
  });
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
          <button type="button" class="ide-history-del" data-id="${t.id}" title="Удалить">✕</button>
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
          const fetcher = window.nbFetch || fetch;
          const r = await fetcher(`/api/agent/tasks/${delBtn.dataset.id}`, { method: "DELETE" });
          if (r.ok) el.remove(); else if (window.showToast) showToast("Не удалось удалить", "error");
        } catch (err) { if (window.showToast) showToast("Ошибка: " + err.message, "error"); }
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
  const empty = document.getElementById("idePreviewEmpty");
  const editorPane = document.getElementById("ideEditorPane");

  // 2026-10-25: если iframe без src — показываем empty, а не чёрный блок
  if (frame && empty) {
    const hasSrc = frame.src && frame.src !== "about:blank" && !/\/index\.html?$/i.test(frame.src);
    if (!hasSrc) {
      frame.hidden = true;
      frame.style.display = "none";
      empty.hidden = false;
      empty.style.display = "flex";
    }
  }

  // Кнопка ⟳ — обновить iframe
  const refreshBtn = document.getElementById("ideRefreshPreviewBtn");  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      if (!frame || !frame.src || frame.src === "about:blank") return;
      try {
        const u = new URL(frame.src, window.location.origin);
        u.searchParams.set("_t", Date.now());
        frame.src = u.toString();
      } catch {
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
      try {
        const abs = new URL(frame.src, window.location.origin).toString();
        window.open(abs, "_blank", "noopener");
      } catch {
        window.open(frame.src, "_blank", "noopener");
      }
    });
  }

  // Табы: preview / editor / changes
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      if (tab.hidden) return;
      tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      const changesPane = document.getElementById("ideChangesPane");
      const seoPane = document.getElementById("ideSeoPane");
      if (changesPane && tab.dataset.tab !== "changes") {
        changesPane.hidden = true;
        changesPane.style.display = "none";
      }
      if (seoPane && tab.dataset.tab !== "seo") seoPane.hidden = true;
      if (tab.dataset.tab === "preview") {
        if (editorPane) {
          editorPane.hidden = true;
          editorPane.classList.remove("fade-in-pane");
        }
        if (frame && frame.src && frame.src !== "about:blank") {
          frame.style.display = "block"; 
          frame.hidden = false;
          empty.style.display = "none"; 
          empty.hidden = true;
          
          // Триггерим анимацию
          frame.classList.remove("fade-in-pane");
          void frame.offsetWidth; // Форсируем reflow
          frame.classList.add("fade-in-pane");
        } else {
          frame.style.display = "none"; frame.hidden = true;
          empty.style.display = "flex"; empty.hidden = false;
        }
      } else if (tab.dataset.tab === "editor") {
        if (editorPane) { editorPane.hidden = false; editorPane.classList.remove("fade-in-pane"); void editorPane.offsetWidth; editorPane.classList.add("fade-in-pane"); }
        frame.style.display = "none"; frame.hidden = true;
        empty.style.display = "none"; empty.hidden = true;
        setTimeout(() => { if (window.__ideFile && window.__ideFile.cm) window.__ideFile.cm.refresh(); }, 30);
      } else if (tab.dataset.tab === "changes") {
        // Фаза 2.3: diff последней задачи агента + Принять/Отклонить.
        if (editorPane) editorPane.hidden = true;
        if (frame) { frame.style.display = "none"; frame.hidden = true; }
        if (empty) { empty.style.display = "none"; empty.hidden = true; }
        if (seoPane) seoPane.hidden = true;
        if (changesPane) {
          changesPane.hidden = false;
          changesPane.style.display = "flex";
          changesPane.classList.remove("fade-in-pane");
          void changesPane.offsetWidth;
          changesPane.classList.add("fade-in-pane");
        }
        loadChanges();
      }
    });
  });

  // Кнопки редактора — навешиваются один раз
  const editBtn = document.getElementById("ideEditBtn");
  const saveBtn = document.getElementById("ideSaveBtn");
  const backBtn = document.getElementById("ideBackToPreviewBtn");
  const statusEl = document.getElementById("ideEditorStatus");

  if (editBtn) editBtn.addEventListener("click", () => {
    const f = window.__ideFile; if (!f) return;
    f.isEditing = true;
    f.cm.setOption("readOnly", false);
    editBtn.style.display = "none";
    saveBtn.style.display = "inline-block";
    f.cm.focus();
  });

  if (saveBtn) saveBtn.addEventListener("click", async () => {
    const f = window.__ideFile; if (!f) return;
    saveBtn.disabled = true; saveBtn.textContent = "⏳";
    try {
      const content = f.cm.getValue();
      const r = await fetch(`/api/projects/${f.projectId}/file`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          // Без CSRF-заголовка сервер отвечает 403 — из-за этого кнопка 💾
          // «не сохраняла» файл (проверено: тот же PUT через curl с CSRF — 200).
          "X-CSRF-Token": (document.cookie.split("; ").find(function (c) { return c.indexOf("csrf=") === 0; }) || "").split("=")[1] || "",
        },
        body: JSON.stringify({ path: f.path, content }),
      });
      const rd = await r.json();
      if (!r.ok) throw new Error(rd.error || "ошибка сохранения");
      f.original = content;
      statusEl.textContent = "✓ Сохранено (" + rd.bytes + " б)";
      statusEl.style.color = "#7fe1f4"; statusEl.style.display = "block";
      setTimeout(() => { statusEl.style.display = "none"; }, 2000);
      f.isEditing = false;
      f.cm.setOption("readOnly", true);
      saveBtn.style.display = "none"; editBtn.style.display = "inline-block";
    } catch (err) {
      statusEl.textContent = "✗ " + err.message;
      statusEl.style.color = "#ff8a80"; statusEl.style.display = "block";
      setTimeout(() => { statusEl.style.display = "none"; statusEl.style.color = "#7fe1f4"; }, 4000);
    } finally {
      saveBtn.disabled = false; saveBtn.textContent = "💾";
    }
  });

  if (backBtn) backBtn.addEventListener("click", () => {
    const f = window.__ideFile;
    if (f && f.isEditing && f.cm.getValue() !== f.original) {
      if (!confirm("Есть несохранённые изменения. Выйти?")) return;
    }
    if (editorPane) editorPane.hidden = true;
    const editorTab = document.getElementById("ideEditorTab");
    if (editorTab) { editorTab.hidden = true; editorTab.classList.remove("active"); }
    const previewTab = document.querySelector('.ide-preview-tab[data-tab="preview"]');
    if (previewTab) previewTab.click();
  });
}

// =============================================================================
//  Фаза 2.3: панель «Изменения» — diff последней задачи агента,
//  «Принять» (оставить коммит) и «Отклонить» (POST /revert).
// =============================================================================
function shortSha(sha) {
  return sha ? String(sha).slice(0, 7) : "—";
}

function filesWord(n) {
  const num = Number(n) || 0;
  if (num % 10 === 1 && num % 100 !== 11) return "файл";
  if (num % 10 >= 2 && num % 10 <= 4 && (num % 100 < 10 || num % 100 >= 20)) return "файла";
  return "файлов";
}

async function loadChanges() {
  const pane = document.getElementById("ideChangesPane");
  if (!pane) return;
  const titleEl = document.getElementById("ideChangesTitle");
  const metaEl = document.getElementById("ideChangesMeta");
  const bodyEl = document.getElementById("ideChangesBody");
  const acceptBtn = document.getElementById("ideAcceptChangesBtn");
  const rejectBtn = document.getElementById("ideRejectChangesBtn");
  if (acceptBtn) acceptBtn.hidden = true;
  if (rejectBtn) rejectBtn.hidden = true;
  window.__ideChanges = null;

  const projectId = window.__ideActiveProjectId;
  if (!projectId) {
    if (titleEl) titleEl.textContent = "Изменения";
    if (metaEl) metaEl.textContent = "Проект не выбран";
    if (bodyEl) bodyEl.innerHTML = '<div class="ide-changes-empty">Выберите проект, чтобы увидеть изменения.</div>';
    return;
  }

  if (titleEl) titleEl.textContent = "Изменения";
  if (metaEl) metaEl.textContent = "Загружаю…";
  if (bodyEl) bodyEl.innerHTML = '<div class="ide-changes-empty">Загружаю diff…</div>';

  try {
    const r = await fetch(`/api/projects/${projectId}/diff`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Не удалось получить diff");

    const acceptedKey = "nb_changes_accepted_" + projectId;
    const accepted = !!d.to && localStorage.getItem(acceptedKey) === d.to;

    if (!d.diff) {
      if (titleEl) titleEl.textContent = "Изменения";
      if (metaEl) metaEl.textContent = d.subject ? d.subject : "Изменений нет";
      if (bodyEl) bodyEl.innerHTML = '<div class="ide-changes-empty">Изменений нет. После задачи агента здесь появится diff.</div>';
      return;
    }

    if (accepted) {
      if (titleEl) titleEl.textContent = "Изменения";
      if (metaEl) metaEl.textContent = "Изменения оставлены · " + shortSha(d.to);
      if (bodyEl) bodyEl.innerHTML = '<div class="ide-changes-empty">Изменения оставлены. Новые правки появятся здесь после следующей задачи.</div>';
      return;
    }

    if (titleEl) titleEl.textContent = "Изменения последней задачи";
    if (metaEl) {
      metaEl.textContent =
        (d.files ? d.files.length : 0) + " " + filesWord(d.files ? d.files.length : 0) +
        " · " + (d.subject || "без описания") +
        " · " + shortSha(d.from) + " → " + shortSha(d.to) +
        (d.truncated ? " · diff обрезан" : "");
    }
    if (bodyEl) {
      bodyEl.innerHTML = window.renderAgentAnswer
        ? window.renderAgentAnswer(d.diff)
        : "<pre>" + esc(d.diff) + "</pre>";
    }
    window.__ideChanges = d;
    if (acceptBtn) acceptBtn.hidden = false;
    if (rejectBtn) rejectBtn.hidden = false;
  } catch (e) {
    if (titleEl) titleEl.textContent = "Изменения";
    if (metaEl) metaEl.textContent = "";
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="ide-changes-empty" style="color:#fca5a5">' + esc(e.message) + "</div>";
    }
  }
}

function initChangesControls() {
  const acceptBtn = document.getElementById("ideAcceptChangesBtn");
  const rejectBtn = document.getElementById("ideRejectChangesBtn");
  const projectId = () => window.__ideActiveProjectId;

  if (acceptBtn) {
    acceptBtn.addEventListener("click", () => {
      const id = projectId();
      const d = window.__ideChanges;
      if (!id || !d || !d.to) return;
      try { localStorage.setItem("nb_changes_accepted_" + id, d.to); } catch (e) { /* приватный режим */ }
      window.__ideChanges = null;
      if (window.showToast) showToast("Изменения оставлены", "success");
      const previewTab = document.querySelector('.ide-preview-tab[data-tab="preview"]');
      if (previewTab) previewTab.click();
    });
  }

  if (rejectBtn) {
    rejectBtn.addEventListener("click", async () => {
      const id = projectId();
      const d = window.__ideChanges;
      if (!id || !d) return;
      if (!confirm("Отклонить изменения последней задачи? Файлы вернутся к предыдущей версии.")) return;

      rejectBtn.disabled = true;
      rejectBtn.textContent = "Отклоняю…";
      try {
        const fetcher = window.nbFetch || fetch;
        const r = await fetcher(`/api/projects/${id}/revert`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        const rd = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(rd.error || "Не удалось отклонить изменения");
        try { localStorage.removeItem("nb_changes_accepted_" + id); } catch (e) { /* приватный режим */ }
        window.__ideChanges = null;
        if (window.showToast) {
          showToast(rd.task_id ? "Изменения отклонены, сайт передеплоится" : "Изменения отклонены", "success");
        }
        if (window.loadProjectPreview) window.loadProjectPreview(id, true);
        const previewTab = document.querySelector('.ide-preview-tab[data-tab="preview"]');
        if (previewTab) previewTab.click();
      } catch (e) {
        if (window.showToast) showToast(e.message, "error");
        const metaEl = document.getElementById("ideChangesMeta");
        if (metaEl) metaEl.textContent = e.message;
      } finally {
        rejectBtn.disabled = false;
        rejectBtn.textContent = "Отклонить";
      }
    });
  }
}

initChangesControls();

// Открыть вкладку «Изменения» (вызывается из chat.js после задачи агента).
window.ideChangesShow = function () {
  const tab = document.getElementById("ideChangesTab");
  if (tab) tab.click();
};

let currentPreviewProjectId = null;
let previewLoadSeq = 0;

// Рекурсивное дерево файлов: API отдаёт вложенные children, старый код
// рендерил только верхний уровень и папки выглядели как файлы.
function renderFileTree(nodes, depth = 0) {
  return (nodes || []).map((n) => {
    const pad = 10 + depth * 14;
    const rel = n.id || n.path || n.name;
    if (n.type === "folder") {
      return `<div class="ide-folder" data-folder-path="${esc(rel)}" style="padding-left:${pad}px">📁 ${esc(n.name)}</div>` +
        `<div class="ide-folder-children" data-folder-children="${esc(rel)}" hidden>` +
        renderFileTree(n.children || [], depth + 1) +
        `</div>`;
    }
    return `<div class="ide-file-item" data-path="${esc(rel)}" style="padding-left:${pad}px">📄 ${esc(n.name)}</div>`;
  }).join("");
}
// Тема превью: iframe отдаётся с CSP sandbox, поэтому родитель не может
// перекрасить его DOM. Тему и чистку применяет сервер (deployProxy.js) по
// параметрам ?preview=1&theme=..., а смена темы перезагружает iframe.
function previewThemeName() {
  return document.documentElement.getAttribute("data-theme") === "nb-light" ? "light" : "dark";
}
function withPreviewParams(src) {
  try {
    const u = new URL(src, location.origin);
    if (u.origin === location.origin && u.pathname.startsWith("/p/")) {
      u.searchParams.set("preview", "1");
      u.searchParams.set("theme", previewThemeName());
      return u.pathname + "?" + u.searchParams.toString();
    }
  } catch (e) { /* невалидный URL — оставляем как есть */ }
  return src;
}
function applyPreviewTheme() {
  const frame = document.getElementById("idePreviewFrame");
  if (!frame || !frame.src) return;
  try {
    const u = new URL(frame.src, location.origin);
    if (u.origin !== location.origin || !u.pathname.startsWith("/p/")) return;
    u.searchParams.set("preview", "1");
    u.searchParams.set("theme", previewThemeName());
    const next = u.pathname + "?" + u.searchParams.toString();
    if (frame.getAttribute("src") !== next) frame.src = next;
  } catch (e) { /* cross-origin — не трогаем */ }
}
if (window.MutationObserver) {
  new MutationObserver(applyPreviewTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
}

async function loadProjectPreview(projectId, forceReload = false) {
  if (currentPreviewProjectId === projectId && !forceReload) return;
  // Каждый новый выбор проекта инвалидирует старые ответы: иначе A→B
  // оставляет файлы/превью A и сохранение может уйти не в тот проект.
  const seq = ++previewLoadSeq;
  window.__ideActiveProjectId = projectId;
  currentPreviewProjectId = projectId;
  const frame = document.getElementById("idePreviewFrame");
  const files = document.getElementById("ideFilesTree");
  const empty = document.getElementById("idePreviewEmpty");
  const titleBar = document.getElementById("idePreviewProjectTitle");
  if (!projectId) return;

  try {
    const res = await fetch(`/api/projects/${projectId}/status`);
    const d = await res.json().catch(() => ({}));
    if (seq !== previewLoadSeq) return;
    // Проект из ссылки мог быть удалён. Раньше в этом случае оставалось
    // «белое» превью и пустой проводник без объяснения — говорим прямо.
    if (!res.ok || !d.project) {
      window.__ideActiveProjectId = null;
      currentPreviewProjectId = null;
      if (frame) { frame.src = "about:blank"; frame.hidden = true; frame.style.display = "none"; }
      if (titleBar) titleBar.style.display = "none";
      if (files) {
        files.innerHTML =
          '<div style="padding:32px 20px;text-align:center;color:#8892b0">' +
          '<div style="font-size:2.5rem;margin-bottom:12px;opacity:0.6">🔍</div>' +
          '<div style="font-size:0.95rem;font-weight:600;color:#e2e8f0;margin-bottom:8px">Проект не найден</div>' +
          '<div style="font-size:0.8rem;line-height:1.6;max-width:240px;margin:0 auto">Возможно, он удалён. Выберите другой проект.</div>' +
          "</div>";
      }
      const explorerSub404 = document.getElementById("ideExplorerSub");
      if (explorerSub404) explorerSub404.textContent = "— проект не найден";
      if (empty) {
        empty.hidden = false;
        empty.innerHTML = "Проект не найден или удалён — выберите другой проект";
      }
      const chip404 = document.getElementById("ideGlobalProject");
      if (chip404) chip404.textContent = "Проект не выбран";
      return;
    }
    const chip = document.getElementById("ideGlobalProject");
    if (d.project && chip) {
      chip.textContent = "📁 " + d.project.name;
      chip.classList.add("has-project");
    }
    const explorerSub = document.getElementById("ideExplorerSub");
    if (explorerSub) explorerSub.textContent = d.project ? d.project.name : "— выберите проект";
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
      } else {
        // Статический черновик: файлы лежат в SITES_ROOT и отдаются /p/<id>/
        // (доступ — только владельцу, см. deployProxy). Раньше без deployUrl
        // превью оставалось пустым/белым.
        previewSrc = `/p/${projectId}/`;
      }
    }
    const urlEl = document.getElementById("idePreviewUrl");
    if (previewSrc) {
      previewSrc = withPreviewParams(previewSrc);
      frame.src = previewSrc; frame.hidden = false; frame.style.display = "block"; empty.hidden = true;
      if (urlEl) {
        const shown = previewSrc.split("?")[0];
        urlEl.textContent = shown.replace(/^https?:\/\//, "").replace(/\/$/, "");
      }
    } else {
      frame.hidden = true; frame.style.display = "none"; empty.hidden = false;
      empty.innerHTML = "⏳ Проект ещё не опубликован";
      if (urlEl) urlEl.textContent = "Превью появится после публикации";
    }
  } catch (e) {}

  try {
    const res = await fetch(`/api/projects/${projectId}/files`);
    const d = await res.json();
    if (seq !== previewLoadSeq) return;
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
      files.innerHTML = renderFileTree(d.tree);
      files.querySelectorAll(".ide-folder").forEach((folder) => {
        folder.addEventListener("click", (e) => {
          e.stopPropagation();
          const children = folder.nextElementSibling;
          if (!children || !children.classList.contains("ide-folder-children")) return;
          children.hidden = !children.hidden;
        });
      });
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

            // === Открыть панель «Редактор» в правой колонке (2026-10-24) ===
            // Не трогаем files.innerHTML — только подсветка активного файла.
            files.querySelectorAll(".ide-file-item").forEach(i => i.classList.remove("active"));
            el.classList.add("active");

            const editorPane = document.getElementById("ideEditorPane");
            const editorTab = document.getElementById("ideEditorTab");
            const editorFileName = document.getElementById("ideEditorFileName");
            const editorHost = document.getElementById("ideEditorHost");
            const previewFrame = document.getElementById("idePreviewFrame");
            const previewEmpty = document.getElementById("idePreviewEmpty");

            // Скрыть превью/empty, показать редактор
            if (previewFrame) { previewFrame.style.display = "none"; previewFrame.hidden = true; }
            if (previewEmpty) { previewEmpty.style.display = "none"; previewEmpty.hidden = true; }
            if (editorPane) { editorPane.hidden = false; editorPane.classList.remove("fade-in-pane"); void editorPane.offsetWidth; editorPane.classList.add("fade-in-pane"); }
            if (editorTab) { editorTab.hidden = false; }
            document.querySelectorAll(".ide-preview-tab").forEach(t => t.classList.remove("active"));
            if (editorTab) editorTab.classList.add("active");
            if (editorFileName) editorFileName.textContent = el.dataset.path;

            // Очистить предыдущий редактор
            if (editorHost) editorHost.innerHTML = "";

            const cm = CodeMirror(editorHost, {
              value: fd.content,
              mode: cmMode,
              theme: "monokai",
              lineNumbers: true,
              readOnly: false,          // настоящий редактор, а не просмотр
              lineWrapping: false,
              indentUnit: 2,
              tabSize: 2,
            });
            setTimeout(() => cm.refresh(), 50);

            // Сохранение: Ctrl/⌘+S или кнопка в шапке редактора.
            // API уже существует: PUT /api/projects/:id/file { path, content }.
            window.__ideEditorSave = async function () {
              const pid = projectId || window.__ideActiveProjectId;
              if (!pid) return;
              const body = JSON.stringify({ path: el.dataset.path, content: cm.getValue() });
              try {
                const r = await fetch("/api/projects/" + encodeURIComponent(pid) + "/file", {
                  method: "PUT",
                  headers: {
                    "Content-Type": "application/json",
                    "X-CSRF-Token": (document.cookie.split("; ").find(function (c) { return c.indexOf("csrf=") === 0; }) || "").split("=")[1] || "",
                  },
                  body: body,
                });
                const d = await r.json().catch(function () { return {}; });
                if (!r.ok) throw new Error(d.error || "Не удалось сохранить");
                if (window.showToast) window.showToast("Сохранено: " + el.dataset.path, "success");
              } catch (e) {
                if (window.showToast) window.showToast(e.message, "error");
              }
            };
            const saveBtn = document.getElementById("ideEditorSave");
            if (saveBtn) saveBtn.onclick = window.__ideEditorSave;
            cm.addKeyMap({
              "Ctrl-S": function () { window.__ideEditorSave(); },
              "Cmd-S": function () { window.__ideEditorSave(); },
            });

            // Сохранить в глобал для обработчиков кнопок (навешаны один раз)
            window.__ideFile = {
              projectId: projectId,
              path: el.dataset.path,
              cm: cm,
              original: fd.content,
              isEditing: false,
            };
          } catch (err) { if (window.showToast) showToast("Ошибка загрузки: " + err.message, "error"); }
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

// =========================================
// IFRAME LOADER LOGIC
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const frame = document.getElementById("idePreviewFrame");
  const loader = document.getElementById("previewLoader");

  if (frame && loader) {
    // При начале загрузки показываем спиннер
    frame.addEventListener("load", () => {
      loader.hidden = true;
    });
    
    // Если src меняется (через кнопку обновления), показываем спиннер
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === "src" && frame.src !== "about:blank") {
          loader.hidden = false;
        }
      });
    });
    observer.observe(frame, { attributes: true });
  }
});


// =========================================
// SEO PANEL LOGIC
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const seoTab = document.getElementById("ideSeoTab");
  
  if (seoTab) {
    seoTab.addEventListener("click", async () => {
      // Скрываем другие панели
      const editorPane = document.getElementById("ideEditorPane");
      const frame = document.getElementById("idePreviewFrame");
      const empty = document.getElementById("idePreviewEmpty");
      const seoPane = document.getElementById("ideSeoPane");
      
      if (editorPane) editorPane.hidden = true;
      if (frame) frame.hidden = true;
      if (empty) empty.hidden = true;
      const changesPane = document.getElementById("ideChangesPane");
      if (changesPane) { changesPane.hidden = true; changesPane.style.display = "none"; }
      if (seoPane) seoPane.hidden = false;
      
      // Загружаем SEO данные
      await loadSeoData();
    });
  }
});

async function loadSeoData() {
  const projectId = window.__ideActiveProjectId;
  const titleEl = document.getElementById("seoTitle");
  const descEl = document.getElementById("seoDesc");
  const h1El = document.getElementById("seoH1");
  
  if (!projectId) {
    titleEl.textContent = "Проект не выбран";
    descEl.textContent = "-";
    h1El.textContent = "-";
    return;
  }

  titleEl.textContent = "Анализ...";
  descEl.textContent = "Анализ...";
  h1El.textContent = "Анализ...";

  try {
    // Получаем список файлов
    const res = await fetch(`/api/projects/${projectId}/files`);
    const data = await res.json();
    
    // Ищем index.html
    const htmlFile = data.tree.find(f => f.path.endsWith('.html') || f.path.endsWith('.htm'));
    
    if (!htmlFile) {
      titleEl.textContent = "HTML файл не найден";
      descEl.textContent = "Создайте index.html";
      h1El.textContent = "-";
      return;
    }

    // Получаем контент файла
    const fileRes = await fetch(`/api/projects/${projectId}/file?path=${encodeURIComponent(htmlFile.path)}`);
    const fileData = await fileRes.json();
    
    // Парсим HTML через DOMParser
    const parser = new DOMParser();
    const doc = parser.parseFromString(fileData.content, "text/html");
    
    const title = doc.querySelector('title')?.innerText || "Не задан";
    const desc = doc.querySelector('meta[name="description"]')?.content || "Не задан";
    const h1s = Array.from(doc.querySelectorAll('h1')).map(h => h.innerText);
    const h1Text = h1s.length ? h1s.join(' | ') : "Не задан";

    titleEl.textContent = title;
    descEl.textContent = desc;
    h1El.textContent = h1Text;
    
  } catch (e) {
    console.error(e);
    titleEl.textContent = "Ошибка загрузки";
  }
}

// Функция для отправки промпта в чат (вызывается из кнопки)
window.askAiToFixSeo = function(field) {
  const instructionEl = document.getElementById("instruction");
  if (!instructionEl) return;

  let prompt = "";
  if (field === 'title') {
    prompt = "Улучши SEO Title для этого сайта. Сделай его цепляющим (до 60 символов) и внеси изменения в код.";
  } else if (field === 'description') {
    prompt = "Улучши SEO Description для этого сайта. Сделай его продающим (до 160 символов) и внеси изменения в код.";
  } else if (field === 'h1') {
    prompt = "Проверь заголовок H1. Если его нет или он неинформативный — создай и внеси изменения в код.";
  }

  instructionEl.value = prompt;
  instructionEl.focus();
  instructionEl.dispatchEvent(new Event('input')); // Триггерим авто-растягивание
};

// =========================================
// SAVE SEO FIELD (Обновление HTML-файла)
// =========================================
window.saveSeoField = async function(field, evt) {
  const projectId = window.__ideActiveProjectId;
  if (!projectId) { if (window.showToast) showToast("Проект не выбран", "error"); return; }

  const btn = evt ? evt.target : document.querySelector('.seo-save-btn');
  if (!btn) return;
  
  const originalText = btn.textContent;
  btn.textContent = "⏳";
  btn.disabled = true;

  try {
    const res = await fetch(`/api/projects/${projectId}/files`);
    const data = await res.json();
    const htmlFile = data.tree.find(f => f.path.endsWith('.html') || f.path.endsWith('.htm'));
    if (!htmlFile) throw new Error("HTML файл не найден");

    const fileRes = await fetch(`/api/projects/${projectId}/file?path=${encodeURIComponent(htmlFile.path)}`);
    const fileData = await fileRes.json();
    
    const parser = new DOMParser();
    const doc = parser.parseFromString(fileData.content, "text/html");

    if (field === 'title') {
      const val = document.getElementById("seoTitleInput").value;
      let titleEl = doc.querySelector('title');
      if (!titleEl) { titleEl = doc.createElement('title'); doc.head.appendChild(titleEl); }
      titleEl.textContent = val;
    } 
    else if (field === 'description') {
      const val = document.getElementById("seoDescInput").value;
      let metaEl = doc.querySelector('meta[name="description"]');
      if (!metaEl) { metaEl = doc.createElement('meta'); metaEl.setAttribute('name', 'description'); doc.head.appendChild(metaEl); }
      metaEl.setAttribute('content', val);
    }
    else if (field === 'h1') {
      const val = document.getElementById("seoH1Input").value;
      let h1El = doc.querySelector('h1');
      if (!h1El) { h1El = doc.createElement('h1'); doc.body.prepend(h1El); }
      h1El.textContent = val;
    }

    const newHtml = "<!DOCTYPE html>" + String.fromCharCode(10) + doc.documentElement.outerHTML;
    const saveRes = await fetch(`/api/projects/${projectId}/file`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: htmlFile.path, content: newHtml }),
    });
    
    if (!saveRes.ok) throw new Error("Ошибка сохранения");
    
    if (window.loadProjectPreview) window.loadProjectPreview(projectId, true);
    
    btn.textContent = "✅ Сохранено";
    setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
  } catch (e) {
    if (window.showToast) showToast("Ошибка: " + e.message, "error");
    btn.textContent = "❌ Ошибка";
    setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
  }
};

// =========================================
// IMAGE UPLOAD (Медиа-библиотека)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  const uploadBtn = document.getElementById("uploadImageBtn");
  const fileInput = document.getElementById("imageUploadInput");

  if (uploadBtn && fileInput) {
    uploadBtn.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files[0];
      if (!file) return;

      const projectId = window.__ideActiveProjectId;
      if (!projectId) { if (window.showToast) showToast("Сначала выберите проект", "error"); return; }

      const originalText = uploadBtn.textContent;
      uploadBtn.textContent = "⏳ Загрузка...";
      uploadBtn.disabled = true;

      const formData = new FormData();
      formData.append("image", file);

      try {
        const res = await fetch(`/api/projects/${projectId}/upload-image`, {
          method: "POST",
          // FormData: Content-Type не задаём (boundary ставит браузер), но CSRF обязателен.
          headers: { "X-CSRF-Token": getCookie("csrf") || "" },
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ошибка загрузки");

        // Вставляем тег <img> в редактор (если он открыт)
        if (window.__ideFile && window.__ideFile.cm) {
          const cm = window.__ideFile.cm;
          const cursor = cm.getCursor();
          const imgTag = `<img src="${data.url}" alt="${file.name.replace(/\.[^/.]+$/, "")}" />`;
          cm.replaceRange(imgTag, cursor);
          if (window.showToast) showToast("Картинка загружена и вставлена в код", "success");
        } else {
          if (window.showToast) showToast("Картинка загружена: " + data.path, "success");
        }

        uploadBtn.textContent = "✅ Загружено";
        setTimeout(() => { uploadBtn.textContent = originalText; uploadBtn.disabled = false; }, 2000);

        // Обновляем превью, если нужно
        if (window.loadProjectPreview) window.loadProjectPreview(projectId, true);

      } catch (e) {
        if (window.showToast) showToast("Ошибка: " + e.message, "error");
        uploadBtn.textContent = "❌ Ошибка";
        setTimeout(() => { uploadBtn.textContent = originalText; uploadBtn.disabled = false; }, 2000);
      }
    });
  }
});

// --- Версии проекта и откат -------------------------------------------------
(function(){
  var modal = document.getElementById("ideVersionsModal");
  var list = document.getElementById("ideVersionsList");
  var msg = document.getElementById("ideVersionsMsg");
  var btn = document.getElementById("ideVersionsBtn");
  if (!modal || !btn) return;
  function esc(x){ return String(x || "").replace(/[&<>"]/g, function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
  function close(){ modal.hidden = true; }
  function reload(){ var id = window.__ideActiveProjectId; if (id && window.loadProjectPreview) window.loadProjectPreview(id, true); }
  async function open(){
    var id = window.__ideActiveProjectId;
    if (!id) { if (window.showToast) showToast("Сначала выберите проект", "error"); return; }
    modal.hidden = false; msg.textContent = "Загружаю историю…"; list.innerHTML = "";
    try {
      var r = await fetch("/api/projects/" + encodeURIComponent(id) + "/versions");
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || "Ошибка");
      var vs = d.versions || [];
      msg.textContent = vs.length ? "Выберите версию, к которой вернуть проект." : "История пока пуста — сделайте первую правку агентом.";
      list.innerHTML = vs.map(function(v, i){
        return "<div style='display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line)'>" +
          "<div style='min-width:0'><div style='font-size:.84rem;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap'>" + esc(v.subject) + "</div>" +
          "<div class='hint' style='font-size:.72rem'>" + esc(v.hash.slice(0,8)) + " · " + esc(v.date) + "</div></div>" +
          "<button type='button' class='btn-ghost' data-restore='" + esc(v.hash) + "' style='padding:4px 10px;white-space:nowrap'>" + (i === 0 ? "Текущая" : "Вернуть") + "</button></div>";
      }).join("");
      list.querySelectorAll("[data-restore]").forEach(function(b){
        if (b.textContent === "Текущая") { b.disabled = true; return; }
        b.addEventListener("click", async function(){
          if (!confirm("Вернуть проект к версии " + b.dataset.restore.slice(0,8) + "? Текущие незакоммиченные правки будут потеряны.")) return;
          b.disabled = true; b.textContent = "Возвращаю…";
          try {
            var rr = await fetch("/api/projects/" + encodeURIComponent(id) + "/versions/" + encodeURIComponent(b.dataset.restore) + "/restore", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": (document.cookie.split("; ").find(function(c){return c.indexOf("csrf=")===0})||"").split("=")[1] || "" }, body: "{}" });
            var dd = await rr.json();
            if (!rr.ok) throw new Error(dd.error || "Ошибка");
            if (window.showToast) showToast("Версия восстановлена", "success");
            close(); reload();
          } catch(e) { alert(e.message || "Ошибка"); b.disabled = false; b.textContent = "Вернуть"; }
        });
      });
    } catch(e) { msg.textContent = "✗ " + (e.message || "Не удалось загрузить историю"); }
  }
  btn.addEventListener("click", open);
  document.getElementById("ideVersionsClose").addEventListener("click", close);
  modal.addEventListener("click", function(e){ if (e.target === modal) close(); });
  var undo = document.getElementById("ideUndoLastBtn");
  if (undo) undo.addEventListener("click", async function(){
    var id = window.__ideActiveProjectId;
    if (!id) return;
    if (!confirm("Отменить последнюю правку агента? Проект вернётся к предыдущей версии.")) return;
    undo.disabled = true; undo.textContent = "Откатываю…";
    try {
      var r = await fetch("/api/projects/" + encodeURIComponent(id) + "/rollback", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": (document.cookie.split("; ").find(function(c){return c.indexOf("csrf=")===0})||"").split("=")[1] || "" }, body: "{}" });
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || "Ошибка");
      if (window.showToast) showToast("Последняя правка отменена", "success");
      close(); reload();
    } catch(e) { alert(e.message || "Ошибка"); undo.disabled = false; undo.textContent = "Отменить последнюю правку"; }
  });
})();

// --- Визуальная проверка ----------------------------------------------------
(function(){
  var modal = document.getElementById("ideVisualModal");
  var body = document.getElementById("ideVisualBody");
  var btn = document.getElementById("ideVisualBtn");
  if (!modal || !btn) return;
  function esc(x){ return String(x || "").replace(/[&<>"]/g, function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
  function close(){ modal.hidden = true; }
  async function run(){
    var id = window.__ideActiveProjectId;
    if (!id) { if (window.showToast) showToast("Сначала выберите проект", "error"); return; }
    modal.hidden = false; body.innerHTML = "<p class='hint'>Делаю скриншоты и проверяю вёрстку…</p>";
    try {
      var r = await fetch("/api/projects/" + encodeURIComponent(id) + "/visual-check", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": (document.cookie.split("; ").find(function(c){return c.indexOf("csrf=")===0})||"").split("=")[1] || "" }, body: "{}" });
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || "Ошибка проверки");
      var views = d.views || [];
      var html = "<p class='hint'>Проверено: " + esc(d.checkedAt || "") + "</p>";
      views.forEach(function(v){
        var m = v.metrics || {};
        var issues = [];
        if (m.overflowX) issues.push("горизонтальное переполнение");
        if (m.brokenImages) issues.push("битых картинок: " + m.brokenImages);
        if (v.errors && v.errors.length) issues.push("ошибок в консоли: " + v.errors.length);
        html += "<div style='margin:14px 0'><b style='text-transform:capitalize'>" + esc(v.kind) + "</b> · " +
          esc(m.innerWidth) + "px · H1: " + esc(m.h1 || "—") + "<br>" +
          "<span class='hint'>" + (issues.length ? "⚠️ " + esc(issues.join("; ")) : "✅ переполнения и битых картинок нет") + "</span>" +
          "<div style='margin-top:8px;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff'>" +
          "<img src='" + esc(v.image) + "' alt='Скриншот " + esc(v.kind) + "' style='display:block;width:100%;height:auto'></div></div>";
      });
      body.innerHTML = html;
    } catch(e) { body.innerHTML = "<p class='hint' style='color:var(--danger)'>✗ " + esc(e.message || "Ошибка") + "</p>"; }
  }
  btn.addEventListener("click", run);
  document.getElementById("ideVisualClose").addEventListener("click", close);
  modal.addEventListener("click", function(e){ if (e.target === modal) close(); });
})();

/* =============================================================================
   Чистое превью + тема (2026-10-31).
   В старых проектах остались артефакты прошлых деплоев: рекламная плашка
   «Этот сайт создан ИИ на Neobrain.site…», виджет-консультант, трекер.
   Хостинг снят — в превью им не место. Превью — наш домен, поэтому чистим
   DOM и внедряем тему прямо в iframe.
   Тема: страницы без своих стилей (например, «ZIP OK») получают фон/цвет
   текущей темы IDE; страницы со своими стилями не перекрашиваем — авторский
   дизайн важнее. `:where()` даёт нулевую специфичность, поэтому любой CSS
   проекта перекрывает наши правила.
   ========================================================================== */
(function cleanPreview() {
  var BASE_CSS = [
    'a[href*="neobrain.uslugi"]{display:none!important}',
    'a[href*="utm_source=watermark"]{display:none!important}',
    '[class*="neobrain-watermark"]{display:none!important}',
    '#neobrain-widget-host{display:none!important}',
    '#supportToggle,#supportPanel,.support-toggle,.support-panel{display:none!important}',
  ].join("\n");
  var THEME_CSS = {
    dark:
      ":where(html){color-scheme:dark;background:#09090b}" +
      ":where(body){background:transparent;color:#fafafa}",
    light:
      ":where(html){color-scheme:light;background:#f8fafc}" +
      ":where(body){background:transparent;color:#0f172a}",
  };
  function themeName() {
    return document.documentElement.getAttribute("data-theme") === "nb-light" ? "light" : "dark";
  }
  function ensureStyle(doc, head, id, css) {
    var st = doc.getElementById(id);
    if (!st) {
      st = doc.createElement("style");
      st.id = id;
      head.appendChild(st);
    }
    if (st.textContent !== css) st.textContent = css;
    return st;
  }
  function apply(frame) {
    try {
      var doc = frame.contentDocument;
      if (!doc || !doc.documentElement) return;
      var head = doc.head || doc.documentElement;
      // 1) Убираем артефакты хостинга (CSS + DOM).
      ensureStyle(doc, head, "nb-clean-preview", BASE_CSS);
      doc
        .querySelectorAll(
          'a[href*="utm_source=watermark"], #neobrain-widget-host, #supportToggle, #supportPanel, .support-toggle, .support-panel'
        )
        .forEach(function (el) { el.remove(); });
      doc
        .querySelectorAll('script[src*="site-widget.js"], script[src*="track.js"]')
        .forEach(function (el) { el.remove(); });
      // 2) Тема: только для страниц без собственного оформления.
      ensureStyle(doc, head, "nb-preview-theme", THEME_CSS[themeName()]);
      doc.documentElement.setAttribute("data-preview-theme", themeName());
    } catch (e) { /* cross-origin — молча пропускаем */ }
  }
  function currentFrame() {
    return document.getElementById("idePreviewFrame");
  }
  function applyAll() {
    var frame = currentFrame();
    if (frame) apply(frame);
  }
  function hook() {
    var frame = currentFrame();
    if (!frame) return;
    frame.addEventListener("load", function () { setTimeout(function () { apply(frame); }, 60); });
    if (frame.src && frame.src !== "about:blank") setTimeout(function () { apply(frame); }, 300);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hook);
  else hook();
  window.addEventListener("load", function () { hook(); applyAll(); });
  // Переключение темы в IDE (common.js меняет data-theme на <html>).
  if (window.MutationObserver) {
    new MutationObserver(applyAll).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  }
})();
