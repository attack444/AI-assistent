// NeoBrain IDE v2: проекты, файлы, редактор, превью и задачи агента.
// Работает с /api/ide/projects/:id/* и /api/agent/*; DOM-классы — существующие .nb-ide-*.
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const shell = document.querySelector(".nb-ide-shell");
  if (!shell) return;

  const projectId = shell.dataset.projectId || "";
  const initialTaskId = shell.dataset.taskId || "";
  const projectSelect = $("ideProjectSelect");
  const workspaceFilter = $("ideWorkspaceFilter");
  const treeEl = $("ideFileTree");
  const editorHost = $("ideEditor");
  const editorFallback = $("ideEditorFallback");
  const terminalHost = $("ideXterm");
  const empty = $("ideEditorEmpty");
  const wrap = $("ideEditorWrap");
  const previewPane = $("idePreviewPane");
  const previewFrame = $("idePreviewFrame");
  const tabsEl = $("ideTabs");
  const crumb = $("ideBreadcrumb");
  const saveBtn = $("ideSaveBtn");
  const saveMsg = $("ideSaveMsg");
  const assistantInput = $("ideAssistantInput");
  const assistantSend = $("ideAssistantSend");
  const assistantLog = $("ideAssistantLog");
  const assistantMsg = $("ideAssistantMsg");
  const terminalText = $("ideTerminalText");
  const cancelTaskBtn = $("ideCancelTask");

  let activePath = "";
  let activeTask = null;
  let autoRunStarted = false;
  let terminalTaskId = "";
  let monacoEditor = null;
  let term = null;
  let termFit = null;
  let terminalSocket = null;
  let terminalReconnectTimer = null;
  let terminalReconnectAttempt = 0;
  let terminalFinished = false;
  let terminalLastEventId = 0;
  const taskWaiters = new Map();

  function isLightTheme() {
    return document.documentElement.getAttribute("data-theme") === "nb-light";
  }

  function applyIdeTheme() {
    if (window.monaco && monacoEditor) {
      window.monaco.editor.setTheme(isLightTheme() ? "vs" : "vs-dark");
    }
    if (term && term.options) {
      term.options.theme = isLightTheme()
        ? { background: "#f7f7f9", foreground: "#17171c", cursor: "#6d4aff" }
        : { background: "#0d0e12", foreground: "#d7d7df", cursor: "#a78bfa" };
    }
    const preview = document.querySelector(".nb-ide-preview");
    if (preview) preview.dataset.theme = isLightTheme() ? "light" : "dark";
  }

  window.addEventListener("nb-theme-change", applyIdeTheme);

  function settleTaskWaiters(taskId, task) {
    if (!taskId || !task || !["completed", "failed", "cancelled"].includes(task.status)) return;
    const waiter = taskWaiters.get(taskId);
    if (!waiter) return;
    taskWaiters.delete(taskId);
    clearTimeout(waiter.timer);
    if (waiter.poll) clearInterval(waiter.poll);
    waiter.resolve(task);
  }

  function waitForTask(taskId) {
    return new Promise((resolve) => {
      const finish = (task) => {
        const waiter = taskWaiters.get(taskId);
        if (!waiter) return;
        taskWaiters.delete(taskId);
        clearTimeout(waiter.timer);
        if (waiter.poll) clearInterval(waiter.poll);
        resolve(task);
      };
      const timer = setTimeout(() => finish(null), 30 * 60 * 1000);
      // Резерв, если WebSocket не доставил финальное событие. Терминал
      // остаётся на WS; это только статус завершения.
      const poll = setInterval(async () => {
        const t = await fetchTask(taskId);
        if (t && ["completed", "failed", "cancelled"].includes(t.status)) finish(t);
      }, 5000);
      taskWaiters.set(taskId, { resolve, timer, poll });
    });
  }

  function toast(message, icon) {
    if (window.Swal) {
      window.Swal.fire({ toast: true, position: "bottom-end", icon: icon || "success", title: message, showConfirmButton: false, timer: 2200, timerProgressBar: true });
    }
  }
  function getEditorValue() {
    return monacoEditor ? monacoEditor.getValue() : (editorFallback ? editorFallback.value : "");
  }
  function setEditorValue(value) {
    if (monacoEditor) monacoEditor.setValue(value || "");
    if (editorFallback) editorFallback.value = value || "";
  }
  function monacoLanguage(p) {
    const ext = String(p || "").split(".").pop().toLowerCase();
    return ({ js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", html: "html", htm: "html", css: "css", json: "json", md: "markdown", py: "python", sql: "sql", sh: "shell", yml: "yaml", yaml: "yaml" })[ext] || "plaintext";
  }
  function initMonaco() {
    if (!editorHost || !window.require) return;
    window.require.config({ paths: { vs: "https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs" } });
    window.require(["vs/editor/editor.main"], function () {
      if (!window.monaco) return;
      // Monaco не умеет жить в flex-контейнере с auto-высотой: он измеряет
      // уже выросший parent и уходит в бесконечный рост. Даём обёртке
      // конкретную высоту до create(); CSS-файлы не меняются.
      if (wrap) {
        const shellHeight = shell && shell.clientHeight ? shell.clientHeight : 650;
        const editorHeight = Math.max(420, shellHeight - 35 - 27 - 150 - 25);
        wrap.style.flex = `0 0 ${editorHeight}px`;
        wrap.style.height = `${editorHeight}px`;
        wrap.style.overflow = "hidden";
      }
      monacoEditor = window.monaco.editor.create(editorHost, {
        value: editorFallback ? editorFallback.value : "",
        language: monacoLanguage(activePath || "index.html"),
        theme: isLightTheme() ? "vs" : "vs-dark",
        // automaticLayout вместе с flex/min-height родителем уходил в
        // бесконечный рост высоты (Monaco измерял уже выросший parent).
        // Раскладываем вручную по размеру обёртки и debounce'им ResizeObserver.
        automaticLayout: false,
        minimap: { enabled: true },
        fontSize: 13,
        lineHeight: 20,
        scrollBeyondLastLine: false,
        padding: { top: 10 },
      });
      let layoutRaf = 0;
      const layoutEditor = () => {
        layoutRaf = 0;
        if (!monacoEditor || !wrap) return;
        monacoEditor.layout({
          width: Math.max(1, wrap.clientWidth),
          height: Math.max(1, wrap.clientHeight),
        });
      };
      const scheduleEditorLayout = () => {
        if (!layoutRaf) layoutRaf = requestAnimationFrame(layoutEditor);
      };
      scheduleEditorLayout();
      if (typeof ResizeObserver !== "undefined" && wrap) {
        new ResizeObserver(scheduleEditorLayout).observe(wrap);
      }
      if (editorFallback) editorFallback.style.display = "none";
    });
  }
  function termLine(text) {
    const color = /\[Error|\[Test\].*замечан/.test(text) ? "\x1b[31m" : /\[Done|\[Free/.test(text) ? "\x1b[32m" : /\[Think|\[Plan/.test(text) ? "\x1b[36m" : /\[Tool/.test(text) ? "\x1b[33m" : "";
    return (color ? color : "") + text + (color ? "\x1b[0m" : "") + "\n";
  }
  function initTerminal() {
    if (!terminalHost || !window.Terminal) return;
    // Xterm должен получить конечную высоту. Иначе FitAddon считает высоту
    // по содержимому и терминал вылезает из 150px-панели, а строки не
    // отрисовываются. CSS-файлы не трогаем.
    if (terminalHost.parentElement) {
      terminalHost.parentElement.style.height = "calc(100% - 35px)";
      terminalHost.parentElement.style.boxSizing = "border-box";
      terminalHost.parentElement.style.overflow = "hidden";
    }
    terminalHost.style.height = "100%";
    term = new window.Terminal({
      convertEol: true,
      cursorBlink: false,
      fontSize: 10.5,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      theme: isLightTheme()
        ? { background: "#f7f7f9", foreground: "#17171c", cursor: "#6d4aff" }
        : { background: "#0d0e12", foreground: "#d7d7df", cursor: "#a78bfa" },
      scrollback: 500,
    });
    term.open(terminalHost);
    if (window.FitAddon) {
      termFit = new window.FitAddon.FitAddon();
      term.loadAddon(termFit);
      termFit.fit();
      new ResizeObserver(() => { try { termFit.fit(); } catch (_) {} }).observe(terminalHost);
    }
    if (terminalText) terminalText.style.display = "none";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function baseName(p) { return String(p || "").split("/").pop() || p; }
  function setSaveMsg(text, ok) {
    if (!saveMsg) return;
    saveMsg.textContent = text || "";
    saveMsg.style.color = ok ? "var(--nb-success)" : "var(--nb-danger)";
    if (text) setTimeout(() => { if (saveMsg.textContent === text) saveMsg.textContent = ""; }, 4000);
  }
  function setAssistantMsg(text, ok) {
    if (!assistantMsg) return;
    assistantMsg.textContent = text || "";
    assistantMsg.style.color = ok ? "var(--nb-success)" : "var(--nb-danger)";
  }

  // --- files ---------------------------------------------------------------
  async function loadTree() {
    if (!projectId || !treeEl) return;
    treeEl.innerHTML = '<p class="nb-hint" style="padding:8px 20px">Загрузка файлов…</p>';
    try {
      const res = await fetch(`/api/ide/projects/${encodeURIComponent(projectId)}/tree`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось прочитать файлы");
      if (!data.tree || !data.tree.length) {
        treeEl.innerHTML = '<p class="nb-hint" style="padding:8px 20px">В проекте пока нет файлов. Создайте первый файл.</p>';
        return;
      }
      treeEl.innerHTML = "";
      renderTree(data.tree, treeEl, 0);
    } catch (e) {
      treeEl.innerHTML = `<p class="nb-hint" style="padding:8px 20px;color:var(--nb-danger)">${esc(e.message)}</p>`;
    }
  }

  function renderTree(nodes, parent, depth) {
    nodes.forEach((node) => {
      if (node.type === "folder") {
        const group = document.createElement("div");
        const folder = document.createElement("div");
        folder.className = "nb-ide-folder";
        folder.style.paddingLeft = `${13 + depth * 12}px`;
        folder.textContent = `⌄ ${node.name}`;
        group.appendChild(folder);
        renderTree(node.children || [], group, depth + 1);
        parent.appendChild(group);
        return;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nb-ide-file";
      btn.dataset.path = node.id;
      btn.style.paddingLeft = `${20 + depth * 12}px`;
      btn.innerHTML = `<span class="nb-ide-file-icon">◇</span> ${esc(node.name)}`;
      // Действия с файлом: переименовать / удалить (появляются при наведении).
      const actions = document.createElement("span");
      actions.className = "nb-ide-file-actions";
      actions.innerHTML = `<span class="nb-ide-file-act" role="button" tabindex="0" data-act="rename" title="Переименовать" aria-label="Переименовать файл">✎</span>` +
        `<span class="nb-ide-file-act" role="button" tabindex="0" data-act="delete" title="Удалить" aria-label="Удалить файл">×</span>`;
      actions.addEventListener("click", (e) => {
        e.stopPropagation();
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (act === "rename") renameFileUi(node);
        else if (act === "delete") deleteFileUi(node);
      });
      btn.appendChild(actions);
      btn.addEventListener("click", () => openFile(node.id, node.name));
      parent.appendChild(btn);
    });
  }

  async function renameFileUi(node) {
    if (!projectId) return;
    const newName = window.prompt("Новое имя файла:", node.name);
    if (!newName || !newName.trim() || newName.trim() === node.name) return;
    if (/[\/\\]/.test(newName)) return setSaveMsg("Имя файла не должно содержать /", false);
    const dir = node.id.includes("/") ? node.id.slice(0, node.id.lastIndexOf("/") + 1) : "";
    const newPath = dir + newName.trim();
    try {
      const res = await nbFetch(`/api/ide/projects/${encodeURIComponent(projectId)}/file/rename`, {
        method: "POST",
        body: JSON.stringify({ path: node.id, newPath }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось переименовать");
      const tab = tabsEl?.querySelector(`[data-ide-path="${CSS.escape(node.id)}"]`);
      if (tab) { tab.dataset.idePath = newPath; tab.innerHTML = `◻ ${esc(baseName(newPath))} <span class="nb-ide-tab-x">×</span>`; }
      if (activePath === node.id) activePath = newPath;
      await loadTree();
      await openFile(newPath, baseName(newPath));
      setSaveMsg("Файл переименован", true);
    } catch (e) {
      setSaveMsg(e.message || String(e), false);
    }
  }

  async function deleteFileUi(node) {
    if (!projectId) return;
    if (!window.confirm(`Удалить файл ${node.name}? Это действие нельзя отменить (бэкапы/версии не затрагиваются).`)) return;
    try {
      const res = await nbFetch(`/api/ide/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(node.id)}`, {
        method: "DELETE",
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось удалить файл");
      const tab = tabsEl?.querySelector(`[data-ide-path="${CSS.escape(node.id)}"]`);
      if (tab) tab.remove();
      if (activePath === node.id) {
        activePath = "";
        if (empty) empty.hidden = false;
        if (wrap) wrap.hidden = true;
        const status = $("ideStatusRight");
        if (status) status.textContent = "UTF-8 · файл не выбран";
      }
      await loadTree();
      setSaveMsg("Файл удалён", true);
    } catch (e) {
      setSaveMsg(e.message || String(e), false);
    }
  }

  // --- скриншоты для vision-модели (deepseek-flash) -------------------------
  let pendingImages = []; // [{ name, dataUrl }]
  const MAX_IMAGES = 3;
  const MAX_IMAGE_BYTES = 1.2 * 1024 * 1024;

  function renderImageChips() {
    const wrap = $("ideImageChips");
    if (!wrap) return;
    wrap.innerHTML = "";
    pendingImages.forEach((img, i) => {
      const chip = document.createElement("span");
      chip.className = "nb-ide-image-chip";
      chip.innerHTML = `<img src="${img.dataUrl}" alt=""><span>${esc(img.name)}</span>` +
        `<button type="button" data-ide-img-x="${i}" aria-label="Убрать скриншот">×</button>`;
      wrap.appendChild(chip);
    });
    wrap.querySelectorAll("[data-ide-img-x]").forEach((btn) => btn.addEventListener("click", () => {
      pendingImages.splice(Number(btn.dataset.ideImgX), 1);
      renderImageChips();
    }));
  }

  function initImageAttach() {
    $("ideImageAttach")?.addEventListener("click", () => $("ideImageInput")?.click());
    $("ideImageInput")?.addEventListener("change", async () => {
      const input = $("ideImageInput");
      const files = Array.from(input.files || []);
      input.value = "";
      for (const file of files) {
        if (pendingImages.length >= MAX_IMAGES) { setAssistantMsg(`Максимум ${MAX_IMAGES} скриншота на задачу`, false); break; }
        if (file.size > MAX_IMAGE_BYTES) { setAssistantMsg(`«${file.name}» больше 1.2 МБ — пропущен`, false); continue; }
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.onerror = () => reject(new Error("не удалось прочитать файл"));
            r.readAsDataURL(file);
          });
          pendingImages.push({ name: String(file.name).slice(0, 200), dataUrl });
        } catch (e) { setAssistantMsg(e.message || String(e), false); }
      }
      renderImageChips();
    });
  }

  function initSearch() {
    const modal = $("ideSearchModal");
    $("ideSearchBtn")?.addEventListener("click", () => { if (modal) modal.hidden = false; $("ideSearchInput")?.focus(); });
    $("ideSearchClose")?.addEventListener("click", () => { if (modal) modal.hidden = true; });
    modal?.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
    const run = async () => {
      const q = $("ideSearchInput").value.trim();
      const box = $("ideSearchResults");
      if (!projectId) return setSaveMsg("Сначала выберите проект", false);
      if (q.length < 2) return;
      box.innerHTML = '<p class="nb-table-empty">Ищем…</p>';
      try {
        const res = await fetch(`/api/ide/projects/${encodeURIComponent(projectId)}/search?q=${encodeURIComponent(q)}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Поиск не удался");
        if (!d.results.length) { box.innerHTML = '<p class="nb-table-empty">Ничего не найдено</p>'; return; }
        box.innerHTML = d.results.map((r) =>
          `<button type="button" class="nb-ide-search-hit" data-path="${esc(r.path)}" data-line="${r.line}">` +
          `<span class="nb-ide-search-path">${esc(r.path)}:${r.line}</span>` +
          `<span class="nb-ide-search-text">${esc(r.text)}</span></button>`
        ).join("");
        box.querySelectorAll(".nb-ide-search-hit").forEach((h) => h.addEventListener("click", async () => {
          const line = Number(h.dataset.line) || 1;
          await openFile(h.dataset.path, baseName(h.dataset.path));
          if (monacoEditor) monacoEditor.setPosition({ lineNumber: line, column: 1 });
          if (modal) modal.hidden = true;
        }));
      } catch (e) {
        box.innerHTML = `<p class="nb-table-empty" style="color:var(--nb-danger)">${esc(e.message || String(e))}</p>`;
      }
    };
    $("ideSearchRun")?.addEventListener("click", run);
    $("ideSearchInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  }

  function ensureTab(path) {
    if (!tabsEl) return;
    let tab = tabsEl.querySelector(`[data-ide-path="${CSS.escape(path)}"]`);
    if (tab) return tab;
    tab = document.createElement("button");
    tab.type = "button";
    tab.className = "nb-ide-tab";
    tab.dataset.idePath = path;
    tab.innerHTML = `◻ ${esc(baseName(path))} <span class="nb-ide-tab-x">×</span>`;
    const previewTab = tabsEl.querySelector('[data-ide-tab="preview"]');
    tabsEl.insertBefore(tab, previewTab || null);
    tab.addEventListener("click", () => openFile(path));
    return tab;
  }

  async function openFile(path, name) {
    if (!projectId) return;
    activePath = path;
    try {
      const res = await fetch(`/api/ide/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось открыть файл");
      if (monacoEditor) {
        setEditorValue(data.content || "");
        const model = monacoEditor.getModel();
        if (model && window.monaco) window.monaco.editor.setModelLanguage(model, monacoLanguage(path));
        if (editorHost) editorHost.style.display = "block";
      } else if (editorFallback) {
        editorFallback.value = data.content || "";
        editorFallback.style.display = "block";
        editorFallback.style.height = "100%";
      }
      if (empty) empty.hidden = true;
      if (wrap) wrap.hidden = false;
      if (previewPane) previewPane.hidden = true;
      if (crumb) crumb.textContent = `src / ${path}`;
      const tab = ensureTab(path);
      tabsEl.querySelectorAll(".nb-ide-tab").forEach((t) => t.classList.toggle("is-active", t === tab));
      shell.querySelectorAll(".nb-ide-file").forEach((f) => f.classList.toggle("is-active", f.dataset.path === path));
      const status = $("ideStatusRight");
      if (status) status.textContent = `UTF-8 · ${name || baseName(path)}`;
      const ctx = $("ideContextFile");
      if (ctx) ctx.textContent = path;
    } catch (e) {
      setSaveMsg(e.message, false);
    }
  }

  async function saveFile() {
    if (!projectId || !activePath || (!monacoEditor && !editorFallback)) return;
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = "Сохраняю…"; }
    try {
      const res = await nbFetch(`/api/ide/projects/${encodeURIComponent(projectId)}/file`, {
        method: "PUT",
        body: JSON.stringify({ path: activePath, content: getEditorValue() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось сохранить файл");
      setSaveMsg("Файл сохранён", true);
      toast("Файл сохранён", "success");
      reloadPreview();
      const output = $("ideOutputText");
      if (output) output.textContent = `${activePath}: сохранено ${d.bytes || 0} байт`;
    } catch (e) {
      setSaveMsg(e.message, false);
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "Сохранить"; }
    }
  }

  async function newFile() {
    if (!projectId) return;
    const path = window.prompt("Путь нового файла (например, src/app.js):");
    if (!path || !path.trim()) return;
    try {
      const res = await nbFetch(`/api/ide/projects/${encodeURIComponent(projectId)}/file`, {
        method: "PUT",
        body: JSON.stringify({ path: path.trim(), content: "" }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось создать файл");
      await loadTree();
      await openFile(path.trim(), baseName(path.trim()));
    } catch (e) { setSaveMsg(e.message, false); }
  }

  // --- preview -------------------------------------------------------------
  async function showPreview() {
    if (!projectId) { setSaveMsg("Сначала выберите проект", false); return; }
    try {
      const res = await fetch(`/api/ide/projects/${encodeURIComponent(projectId)}/preview`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Превью недоступно");
      if (previewFrame) previewFrame.src = d.url;
      if (previewPane) previewPane.hidden = false;
      if (wrap) wrap.hidden = true;
      if (empty) empty.hidden = true;
      tabsEl.querySelectorAll(".nb-ide-tab").forEach((t) => t.classList.toggle("is-active", t.dataset.ideTab === "preview"));
      const status = $("ideStatusRight");
      if (status) status.textContent = d.published ? "Превью опубликовано" : "Черновик /p/";
    } catch (e) { setSaveMsg(e.message, false); }
  }

  // После Ctrl+S обновляем уже открытый iframe, не переключая вкладку.
  function reloadPreview() {
    if (!previewFrame || !previewPane || previewPane.hidden) return;
    try {
      const u = new URL(previewFrame.src, location.href);
      u.searchParams.set("_r", String(Date.now()));
      previewFrame.src = u.toString();
    } catch (e) { /* iframe ещё не инициализирован */ }
  }

  // --- terminal (WebSocket + xterm.js) --------------------------------------
  function terminalWrite(text) {
    const value = String(text || "");
    if (term) term.write(value.replace(/\n/g, "\r\n"));
    else if (terminalText) {
      terminalText.style.display = "block";
      terminalText.textContent += value + "\n";
    }
  }

  function renderTerminal(task) {
    const logs = Array.isArray(task && task.logs) ? task.logs : [];
    terminalFinished = ["completed", "failed", "cancelled"].includes(task && task.status);
    if (term) term.clear();
    else if (terminalText) terminalText.textContent = "";
    if (!logs.length) {
      terminalWrite(task && task.status === "pending" ? "[Queue] Задача в очереди. Запускаю…" : "Терминал готов. Логи появятся после запуска задачи.");
      return;
    }
    logs.forEach((l) => { if (l && l.text) terminalWrite(termLine(l.text)); });
    const status = task.status === "failed" ? "завершена с ошибкой" : task.status === "completed" ? "завершена" : "выполняется";
    terminalWrite(termLine(`[Status] ${status}`));
    if (termFit) { try { termFit.fit(); } catch (_) {} }
    settleTaskWaiters(task.id, task);
  }

  function closeTerminalSocket() {
    if (terminalReconnectTimer) {
      clearTimeout(terminalReconnectTimer);
      terminalReconnectTimer = null;
    }
    if (terminalSocket) {
      try { terminalSocket.close(); } catch (_) {}
      terminalSocket = null;
    }
  }

  function scheduleTerminalReconnect(taskId) {
    if (terminalReconnectTimer || terminalFinished || terminalTaskId !== taskId) return;
    const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(terminalReconnectAttempt, 5)));
    terminalReconnectAttempt++;
    terminalReconnectTimer = setTimeout(() => {
      terminalReconnectTimer = null;
      if (terminalTaskId === taskId && !terminalFinished) connectTerminal(taskId);
    }, delay);
  }

  function connectTerminal(taskId) {
    if (!taskId) return;
    if (terminalTaskId !== taskId) {
      terminalReconnectAttempt = 0;
      terminalFinished = false;
      terminalLastEventId = 0;
    }
    terminalTaskId = taskId;
    closeTerminalSocket();
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const after = terminalLastEventId > 0 ? `&after=${encodeURIComponent(terminalLastEventId)}` : "";
    const url = `${proto}//${location.host}/ws/agent/terminal?task=${encodeURIComponent(taskId)}${after}`;
    try {
      terminalSocket = new WebSocket(url);
    } catch (e) {
      terminalWrite("[Error] WebSocket недоступен: " + (e.message || e));
      scheduleTerminalReconnect(taskId);
      return;
    }
    terminalSocket.onopen = () => {
      terminalReconnectAttempt = 0;
      terminalWrite("[WS] Терминал подключён");
    };
    terminalSocket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "terminal" && msg.task) renderTerminal(msg.task);
        if (msg.type === "agent_event" && msg.event) {
          const ev = msg.event;
          const eid = Number(ev.id);
          if (Number.isFinite(eid) && eid > 0) {
            // Реконнект replay'ит события после after — не дублируем уже
            // показанные строки.
            if (eid <= terminalLastEventId) return;
            terminalLastEventId = eid;
          }
          if (ev.text) terminalWrite(termLine(ev.text));
          if (["completed", "failed", "cancelled"].includes(ev.status)) {
            terminalFinished = true;
            settleTaskWaiters(terminalTaskId, { id: terminalTaskId, status: ev.status });
          }
        }
      } catch (e) {
        terminalWrite("[Error] Некорректный ответ терминала");
      }
    };
    terminalSocket.onerror = () => { terminalWrite("[Error] WebSocket недоступен"); };
    terminalSocket.onclose = () => {
      terminalSocket = null;
      scheduleTerminalReconnect(taskId);
    };
  }

  // --- assistant / AgentTask -------------------------------------------------
  function appendAssistant(text) {
    if (!assistantLog) return;
    const el = document.createElement("div");
    el.style.whiteSpace = "pre-wrap";
    el.style.color = "var(--nb-text)";
    el.style.fontSize = "10.5px";
    el.style.lineHeight = "1.55";
    el.style.marginTop = "10px";
    el.textContent = text || "";
    assistantLog.appendChild(el);
  }

  async function refreshBalance() {
    try {
      const res = await fetch("/api/auth/me");
      if (!res.ok) return;
      const d = await res.json();
      const bal = Number(d.user && d.user.balanceRub || 0).toFixed(2);
      document.querySelectorAll("[data-ide-balance]").forEach((el) => { el.textContent = bal; });
      const sidebar = document.querySelector(".app-balance-row strong");
      if (sidebar) sidebar.innerHTML = `${Number(bal).toLocaleString("ru-RU", { maximumFractionDigits: 0 })} <small>₽</small>`;
    } catch (e) {}
  }

  async function fetchTask(taskId) {
    const res = await fetch(`/api/agent/tasks/${encodeURIComponent(taskId)}`);
    if (!res.ok) return null;
    const d = await res.json().catch(() => ({}));
    return d.task || null;
  }

  async function runTask(task) {
    if (!task || !task.id) return;
    activeTask = task;
    connectTerminal(task.id);
    if (cancelTaskBtn) {
      cancelTaskBtn.hidden = ["completed", "failed", "cancelled"].includes(task.status);
      cancelTaskBtn.disabled = false;
      cancelTaskBtn.textContent = "Отменить";
    }
    if (assistantInput) assistantInput.value = task.instruction || "";
    setAssistantMsg("Выполняю задачу…", true);
    if (assistantSend) { assistantSend.disabled = true; assistantSend.textContent = "Выполняю…"; }
    try {
      let finalTask = null;
      if (task.status === "queued" || task.status === "running") {
        const current = await fetchTask(task.id);
        if (current && ["completed", "failed", "cancelled"].includes(current.status)) {
          finalTask = current;
        } else {
          finalTask = await waitForTask(task.id);
        }
      } else {
        const waiter = waitForTask(task.id);
        const res = await nbFetch(`/api/agent/tasks/${encodeURIComponent(task.id)}/run`, {
          method: "POST",
          body: "{}",
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Задача не поставлена в очередь");
        finalTask = await waiter;
      }
      finalTask = finalTask || await fetchTask(task.id);
      if (!finalTask) throw new Error("Не удалось получить статус задачи");
      finalTask = await fetchTask(task.id) || finalTask;
      if (!["completed", "failed", "cancelled"].includes(finalTask.status)) {
        throw new Error("Задача ещё выполняется. Обновите страницу или дождитесь завершения.");
      }
      if (finalTask.status === "failed" || finalTask.status === "cancelled") {
        throw new Error(finalTask.result || "Задача завершилась с ошибкой");
      }
      const text = finalTask.result || "Задача выполнена.";
      appendAssistant(text);
      const box = $("ideTaskResult");
      if (box) { box.textContent = text; box.style.whiteSpace = "pre-wrap"; }
      const note = $("ideTaskResultNote");
      if (note) note.textContent = "Результат сохранён в истории задачи.";
      setAssistantMsg("Готово", true);
      await loadTree();
      await refreshBalance();
      toast("Задача выполнена", "success");
      if (window.NProgress) window.NProgress.done();
    } catch (e) {
      setAssistantMsg(e.message || String(e), false);
      appendAssistant("Ошибка: " + (e.message || String(e)));
    } finally {
      if (assistantSend) { assistantSend.disabled = false; assistantSend.textContent = "↑ Отправить"; }
      if (cancelTaskBtn) cancelTaskBtn.hidden = true;
    }
  }

  async function createAndRunTask() {
    const instruction = assistantInput ? assistantInput.value.trim() : "";
    if (!instruction) { setAssistantMsg("Опишите задачу.", false); assistantInput?.focus(); return; }
    if (assistantSend) { assistantSend.disabled = true; assistantSend.textContent = "Создаю…"; }
    try {
      const body = { instruction, mode: "build" };
      if (projectId) body.project_context = projectId;
      // Скриншоты → vision-модель (deepseek-flash) через вложения задачи.
      if (pendingImages.length) {
        body.attachments = pendingImages.map((img) => ({ name: img.name, content: img.dataUrl, kind: "image" }));
      }
      if (window.crypto && crypto.randomUUID) body.clientRequestId = crypto.randomUUID();
      const res = await nbFetch("/api/agent/tasks", { method: "POST", body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось создать задачу");
      pendingImages = [];
      renderImageChips();
      await runTask(d.task);
    } catch (e) {
      setAssistantMsg(e.message || String(e), false);
      if (assistantSend) { assistantSend.disabled = false; assistantSend.textContent = "↑ Отправить"; }
    }
  }

  async function loadInitialTask() {
    if (!initialTaskId) return;
    try {
      const res = await fetch(`/api/agent/tasks/${encodeURIComponent(initialTaskId)}`);
      if (!res.ok) return;
      const d = await res.json();
      const task = d.task;
      if (!task) return;
      activeTask = task;
      connectTerminal(task.id);
      if (assistantInput) assistantInput.value = task.instruction || "";
      if (task.result) {
        const box = $("ideTaskResult");
        if (box) { box.textContent = task.result; box.style.whiteSpace = "pre-wrap"; }
        const note = $("ideTaskResultNote");
        if (note) note.textContent = task.status === "failed" ? "Задача завершилась с ошибкой." : "Результат сохранён в истории задачи.";
        return;
      }
      if (["pending", "queued", "running"].includes(task.status) && !autoRunStarted) {
        autoRunStarted = true;
        await runTask(task);
      }
    } catch (e) {}
  }

  // --- init -----------------------------------------------------------------
  function init() {
    projectSelect?.addEventListener("change", () => {
      if (projectSelect.value) window.location.href = `/neobrain/ide?project=${encodeURIComponent(projectSelect.value)}`;
    });
    workspaceFilter?.addEventListener("change", () => {
      const ws = workspaceFilter.value;
      if (!ws || !projectSelect) return;
      const opt = Array.from(projectSelect.options).find((o) => o.dataset.workspace === ws);
      if (opt) window.location.href = `/neobrain/ide?project=${encodeURIComponent(opt.value)}`;
    });
    saveBtn?.addEventListener("click", saveFile);
    $("ideNewFile")?.addEventListener("click", newFile);
    initSearch();
    initImageAttach();
    // Мобильный проводник: кнопка «Файлы» открывает шторку, фон/крестик закрывают.
    const explorer = $("ideExplorer");
    const explorerBackdrop = $("ideExplorerBackdrop");
    function setExplorerOpen(open) {
      explorer?.classList.toggle("open", open);
      if (explorerBackdrop) explorerBackdrop.hidden = !open;
    }
    $("ideFilesToggle")?.addEventListener("click", () => setExplorerOpen(true));
    $("ideFilesClose")?.addEventListener("click", () => setExplorerOpen(false));
    explorerBackdrop?.addEventListener("click", () => setExplorerOpen(false));
    $("idePreviewTop")?.addEventListener("click", showPreview);
    tabsEl?.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-ide-tab='preview']");
      if (tab) showPreview();
    });
    document.querySelectorAll("[data-ide-term]").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll("[data-ide-term]").forEach((t) => t.classList.toggle("is-active", t === tab));
        const term = $("ideTerminalPanel"), out = $("ideOutputPanel");
        if (term) term.hidden = tab.dataset.ideTerm !== "terminal";
        if (out) out.hidden = tab.dataset.ideTerm !== "output";
      });
    });
    document.querySelectorAll("[data-ide-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (assistantInput) { assistantInput.value = btn.dataset.idePrompt || ""; assistantInput.focus(); }
      });
    });
    assistantSend?.addEventListener("click", createAndRunTask);
    cancelTaskBtn?.addEventListener("click", async () => {
      const id = activeTask && activeTask.id;
      if (!id || cancelTaskBtn.disabled) return;
      cancelTaskBtn.disabled = true;
      cancelTaskBtn.textContent = "Отменяю…";
      try {
        const res = await nbFetch(`/api/agent/tasks/${encodeURIComponent(id)}/cancel`, {
          method: "POST",
          body: "{}",
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Не удалось отменить задачу");
        if (d.status === "cancelled") cancelTaskBtn.hidden = true;
        setAssistantMsg(d.status === "cancelled" ? "Задача отменена" : "Останавливаю после текущего шага…", true);
        toast("Отмена запрошена", "success");
      } catch (e) {
        cancelTaskBtn.disabled = false;
        cancelTaskBtn.textContent = "Отменить";
        setAssistantMsg(e.message || String(e), false);
      }
    });
    assistantInput?.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") createAndRunTask();
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveFile(); }
    });
    loadTree();
    initMonaco();
    initTerminal();
    applyIdeTheme();
    loadInitialTask();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
