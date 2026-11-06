// История проекта: версии, diff, откат, восстановление, бэкапы.
// UI использует существующие .modal-card/.nb-* и API проекта.
(function () {
  "use strict";

  const shell = document.querySelector(".nb-ide-shell[data-project-id]");
  const projectId = shell && shell.dataset.projectId;
  const modal = document.getElementById("ideHistoryModal");
  if (!projectId || !modal) return;

  const btn = document.getElementById("ideHistoryBtn");
  const closeBtn = document.getElementById("ideHistoryClose");
  const tabBtns = Array.from(modal.querySelectorAll("[data-history-tab]"));
  const versionPanel = modal.querySelector('[data-history-panel="versions"]');
  const backupPanel = modal.querySelector('[data-history-panel="backups"]');
  const versionList = document.getElementById("ideVersionList");
  const diffBox = document.getElementById("ideHistoryDiff");
  const restoreBtn = document.getElementById("ideRestoreVersionBtn");
  const revertBtn = document.getElementById("ideRevertBtn");
  const backupList = document.getElementById("ideBackupList");
  const backupCreate = document.getElementById("ideBackupCreate");
  const status = document.getElementById("ideHistoryStatus");

  let versions = [];
  let selectedHash = "";
  let loadedBackups = false;

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));

  const flash = (message, ok) => {
    if (typeof window.nbFlash === "function") window.nbFlash(message, ok ? "success" : "error");
    else if (status) status.textContent = message;
  };

  const setStatus = (message, isError) => {
    if (!status) return;
    status.textContent = message || "";
    status.classList.toggle("is-error", !!isError);
  };

  const setBusy = (el, busy, text) => {
    if (!el) return;
    if (busy) {
      el.dataset.oldText = el.textContent;
      el.disabled = true;
      el.textContent = text || "Загрузка…";
    } else {
      el.disabled = false;
      el.textContent = el.dataset.oldText || el.textContent;
    }
  };

  const fmtDate = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  };

  const short = (hash) => String(hash || "").slice(0, 7);

  function renderVersions() {
    if (!versionList) return;
    if (!versions.length) {
      versionList.innerHTML = '<p class="nb-table-empty">История пока пуста. Изменения появятся после первой задачи агента или сохранения файла.</p>';
      if (revertBtn) revertBtn.hidden = true;
      return;
    }
    versionList.innerHTML = versions
      .map((v, index) => {
        const active = v.hash === selectedHash;
        return `<button type="button" class="nb-history-item${active ? " is-active" : ""}" data-version="${esc(v.hash)}">
          <span class="nb-history-hash">${esc(short(v.hash))}</span>
          <span class="nb-history-subject">${esc(v.subject || "Без описания")}</span>
          <span class="nb-history-date">${esc(fmtDate(v.date))}${index === 0 ? " · текущая" : ""}</span>
        </button>`;
      })
      .join("");
    versionList.querySelectorAll("[data-version]").forEach((el) => {
      el.addEventListener("click", () => showDiff(el.dataset.version));
    });
    if (!selectedHash) showDiff(versions[0].hash);
  }

  function renderDiff(data) {
    if (!diffBox) return;
    const files = Array.isArray(data.files) ? data.files : [];
    if (!data.diff) {
      diffBox.innerHTML = `<div class="nb-history-empty"><b>Изменений нет</b><span>Выбранная версия совпадает с текущей.</span></div>`;
      if (restoreBtn) restoreBtn.hidden = true;
      return;
    }
    const lines = String(data.diff).split("\n").map((line) => {
      let cls = "diff-line diff-context";
      if (/^diff --git/.test(line) || /^(---|\+\+\+)\s/.test(line)) cls = "diff-line diff-file";
      else if (/^@@/.test(line)) cls = "diff-line diff-hunk";
      else if (/^\+(?!\+\+)/.test(line)) cls = "diff-line diff-add";
      else if (/^-(?!--)/.test(line)) cls = "diff-line diff-remove";
      return `<div class="${cls}">${esc(line) || "&nbsp;"}</div>`;
    });
    diffBox.innerHTML = `<div class="nb-history-diff-meta">${files.length ? `${files.length} файл(ов) · ` : ""}${data.subject ? esc(data.subject) : "изменения после версии"}</div><div class="diff-view nb-history-diff">${lines.join("")}</div>`;
    if (restoreBtn) restoreBtn.hidden = !selectedHash || selectedHash === (versions[0] && versions[0].hash);
  }

  async function showDiff(hash) {
    selectedHash = hash;
    renderVersionsActive();
    setStatus("Загружаю diff…");
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/diff?from=${encodeURIComponent(hash)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось получить diff");
      renderDiff(data);
      setStatus("");
    } catch (e) {
      if (diffBox) diffBox.innerHTML = `<div class="nb-history-empty"><b>Ошибка</b><span>${esc(e.message)}</span></div>`;
      setStatus(e.message, true);
    }
  }

  function renderVersionsActive() {
    if (!versionList) return;
    versionList.querySelectorAll("[data-version]").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.version === selectedHash);
    });
  }

  async function loadVersions() {
    if (!versionList) return;
    versionList.innerHTML = '<p class="nb-table-empty">Загрузка истории…</p>';
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/versions`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось загрузить историю");
      versions = Array.isArray(data.versions) ? data.versions : [];
      selectedHash = versions[0] ? versions[0].hash : "";
      renderVersions();
      await loadRevertState();
      setStatus("");
    } catch (e) {
      versionList.innerHTML = `<p class="nb-table-empty">${esc(e.message)}</p>`;
      setStatus(e.message, true);
    }
  }

  async function loadRevertState() {
    if (!revertBtn) return;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/diff`);
      const data = await res.json().catch(() => ({}));
      revertBtn.hidden = !(res.ok && data.diff && /^Agent:/.test(String(data.subject || "")));
    } catch (e) {
      revertBtn.hidden = true;
    }
  }

  async function restoreVersion() {
    if (!selectedHash || !restoreBtn) return;
    if (!window.confirm(`Восстановить версию ${short(selectedHash)}? Незакоммиченные изменения будут потеряны.`)) return;
    setBusy(restoreBtn, true, "Восстанавливаю…");
    try {
      const res = await nbFetch(`/api/projects/${encodeURIComponent(projectId)}/versions/${encodeURIComponent(selectedHash)}/restore`, { method: "POST", body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось восстановить версию");
      flash("Версия восстановлена", true);
      window.setTimeout(() => window.location.reload(), 500);
    } catch (e) {
      flash(e.message, false);
      setBusy(restoreBtn, false);
    }
  }

  async function revertLast() {
    if (!revertBtn) return;
    if (!window.confirm("Отменить последнюю правку агента? Проект вернётся к предыдущей версии.")) return;
    setBusy(revertBtn, true, "Отменяю…");
    try {
      const res = await nbFetch(`/api/projects/${encodeURIComponent(projectId)}/revert`, { method: "POST", body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось отменить правку");
      flash("Последняя правка отменена", true);
      window.setTimeout(() => window.location.reload(), 500);
    } catch (e) {
      flash(e.message, false);
      setBusy(revertBtn, false);
    }
  }

  async function loadBackups() {
    if (!backupList || loadedBackups) return;
    loadedBackups = true;
    backupList.innerHTML = '<p class="nb-table-empty">Загрузка резервных копий…</p>';
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/backups`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось загрузить бэкапы");
      const items = Array.isArray(data.backups) ? data.backups : [];
      if (!items.length) {
        backupList.innerHTML = '<p class="nb-table-empty">Резервных копий пока нет. Создайте первую перед рискованной правкой.</p>';
        return;
      }
      backupList.innerHTML = items.map((b) => `<div class="nb-history-backup">
        <div><b>${esc(fmtDate(b.createdAt))}</b><span>${esc((b.size / 1024 / 1024).toFixed(1))} МБ · ${esc(b.name)}</span></div>
        <button type="button" class="nb-btn nb-btn--ghost nb-btn--sm" data-backup="${esc(b.name)}">Восстановить</button>
      </div>`).join("");
      backupList.querySelectorAll("[data-backup]").forEach((el) => {
        el.addEventListener("click", () => restoreBackup(el.dataset.backup));
      });
    } catch (e) {
      loadedBackups = false;
      backupList.innerHTML = `<p class="nb-table-empty">${esc(e.message)}</p>`;
    }
  }

  async function createBackup() {
    if (!backupCreate) return;
    setBusy(backupCreate, true, "Создаю…");
    try {
      const res = await nbFetch(`/api/projects/${encodeURIComponent(projectId)}/backups`, { method: "POST", body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось создать бэкап");
      loadedBackups = false;
      await loadBackups();
      flash("Резервная копия создана", true);
    } catch (e) {
      flash(e.message, false);
    } finally {
      setBusy(backupCreate, false);
    }
  }

  async function restoreBackup(name) {
    if (!window.confirm(`Восстановить резервную копию от ${name}? Текущие файлы будут заменены.`)) return;
    setStatus("Восстанавливаю копию…");
    try {
      const res = await nbFetch(`/api/projects/${encodeURIComponent(projectId)}/backups/${encodeURIComponent(name)}/restore`, { method: "POST", body: "{}" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Не удалось восстановить копию");
      flash("Копия восстановлена", true);
      window.setTimeout(() => window.location.reload(), 500);
    } catch (e) {
      flash(e.message, false);
      setStatus(e.message, true);
    }
  }

  function openModal(tab) {
    modal.hidden = false;
    document.body.classList.add("modal-open");
    switchTab(tab || "versions");
    if (tab === "backups") loadBackups();
    else loadVersions();
  }

  function closeModal() {
    modal.hidden = true;
    document.body.classList.remove("modal-open");
  }

  function switchTab(name) {
    tabBtns.forEach((el) => el.classList.toggle("is-active", el.dataset.historyTab === name));
    if (versionPanel) versionPanel.hidden = name !== "versions";
    if (backupPanel) backupPanel.hidden = name !== "backups";
    if (name === "backups") loadBackups();
    else if (!versions.length) loadVersions();
  }

  btn?.addEventListener("click", () => openModal("versions"));
  closeBtn?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.hidden) closeModal(); });
  tabBtns.forEach((el) => el.addEventListener("click", () => switchTab(el.dataset.historyTab)));
  restoreBtn?.addEventListener("click", restoreVersion);
  revertBtn?.addEventListener("click", revertLast);
  backupCreate?.addEventListener("click", createBackup);

  if (new URLSearchParams(window.location.search).get("history") === "1") openModal("versions");
})();
