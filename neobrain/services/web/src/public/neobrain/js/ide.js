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
  const treeEl = $("ideFileTree");
  const editor = $("ideEditor");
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

  let activePath = "";
  let activeTask = null;
  let autoRunStarted = false;
  let terminalTimer = null;
  let terminalTaskId = "";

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
      btn.addEventListener("click", () => openFile(node.id, node.name));
      parent.appendChild(btn);
    });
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
      if (editor) {
        editor.value = data.content || "";
        editor.hidden = false;
        editor.style.display = "block";
        editor.style.height = "100%";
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
    if (!projectId || !activePath || !editor) return;
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = "Сохраняю…"; }
    try {
      const res = await nbFetch(`/api/ide/projects/${encodeURIComponent(projectId)}/file`, {
        method: "PUT",
        body: JSON.stringify({ path: activePath, content: editor.value }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось сохранить файл");
      setSaveMsg("Файл сохранён", true);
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

  // --- terminal -------------------------------------------------------------
  function stopTerminalPolling() {
    if (terminalTimer) clearInterval(terminalTimer);
    terminalTimer = null;
  }

  function renderTerminal(task) {
    if (!terminalText) return;
    const logs = Array.isArray(task && task.logs) ? task.logs : [];
    if (!logs.length) {
      terminalText.textContent = task && task.status === "pending"
        ? "Задача в очереди. Запускаю…"
        : "Терминал готов. Логи появятся после запуска задачи.";
      return;
    }
    const status = task.status === "failed"
      ? "завершена с ошибкой"
      : task.status === "completed"
        ? "завершена"
        : "выполняется";
    terminalText.textContent = logs.map((l) => l && l.text ? l.text : "").filter(Boolean).join("\n") + `\n\n[Status] ${status}`;
  }

  async function refreshTerminal(taskId) {
    if (!taskId || !terminalText) return;
    try {
      const res = await fetch(`/api/agent/tasks/${encodeURIComponent(taskId)}/terminal`);
      if (!res.ok) return;
      const d = await res.json();
      if (!d.task || taskId !== terminalTaskId) return;
      renderTerminal(d.task);
      if (d.task.status === "completed" || d.task.status === "failed") stopTerminalPolling();
    } catch (e) {}
  }

  function startTerminalPolling(taskId) {
    if (!taskId) return;
    stopTerminalPolling();
    terminalTaskId = taskId;
    refreshTerminal(taskId);
    terminalTimer = setInterval(() => refreshTerminal(taskId), 1200);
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

  async function runTask(task) {
    if (!task || !task.id) return;
    activeTask = task;
    startTerminalPolling(task.id);
    if (assistantInput) assistantInput.value = task.instruction || "";
    setAssistantMsg("Выполняю задачу…", true);
    if (assistantSend) { assistantSend.disabled = true; assistantSend.textContent = "Выполняю…"; }
    try {
      const body = {
        instruction: task.instruction,
        taskId: task.id,
        mode: task.mode === "plan" ? "plan" : "build",
      };
      if (task.projectId) body.projectId = task.projectId;
      if (task.model) body.settings = { model: task.model };
      const res = await nbFetch("/api/agent/run", { method: "POST", body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Задача не выполнена");
      appendAssistant(d.text || "Задача выполнена.");
      setAssistantMsg(d.completed === false ? "Задача завершилась с замечаниями" : "Готово", d.completed !== false);
      const note = $("ideTaskResultNote");
      if (note) note.textContent = "Результат сохранён в истории задачи.";
      await loadTree();
      await refreshBalance();
      await refreshTerminal(task.id);
    } catch (e) {
      setAssistantMsg(e.message || String(e), false);
      appendAssistant("Ошибка: " + (e.message || String(e)));
    } finally {
      if (assistantSend) { assistantSend.disabled = false; assistantSend.textContent = "↑ Отправить"; }
    }
  }

  async function createAndRunTask() {
    const instruction = assistantInput ? assistantInput.value.trim() : "";
    if (!instruction) { setAssistantMsg("Опишите задачу.", false); assistantInput?.focus(); return; }
    if (assistantSend) { assistantSend.disabled = true; assistantSend.textContent = "Создаю…"; }
    try {
      const body = { instruction, mode: "build" };
      if (projectId) body.project_context = projectId;
      const res = await nbFetch("/api/agent/tasks", { method: "POST", body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Не удалось создать задачу");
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
      startTerminalPolling(task.id);
      if (assistantInput) assistantInput.value = task.instruction || "";
      if (task.result) {
        const box = $("ideTaskResult");
        if (box) { box.textContent = task.result; box.style.whiteSpace = "pre-wrap"; }
        const note = $("ideTaskResultNote");
        if (note) note.textContent = task.status === "failed" ? "Задача завершилась с ошибкой." : "Результат сохранён в истории задачи.";
        return;
      }
      if (task.status === "pending" && !autoRunStarted) {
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
    saveBtn?.addEventListener("click", saveFile);
    $("ideNewFile")?.addEventListener("click", newFile);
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
    assistantInput?.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") createAndRunTask();
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveFile(); }
    });
    loadTree();
    loadInitialTask();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
