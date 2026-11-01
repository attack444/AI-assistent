// Проекты NeoBrain (2026-11-01): без хостинга. Только IDE, ZIP, память,
// откат и удаление. Никаких deploy/publish/domain/ZIP-upload/поллинга.
(function () {
  "use strict";

  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString("ru-RU", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function projectRow(p) {
    const created = p.createdAt ? fmtDate(p.createdAt) : "";
    const id = encodeURIComponent(p.id);
    return `<div class="proj-row" data-id="${p.id}">
      <div class="proj-main">
        <div class="proj-name-wrap"><span class="proj-name">${escapeHtml(p.name)}</span></div>
        <div class="proj-sub">
          <span class="proj-type">${p.type === "dynamic" ? "⚙ dynamic" : "🌐 static"}</span>
          ${created ? `<span class="proj-time">· создан ${escapeHtml(created)}</span>` : ""}
        </div>
      </div>
      <div class="proj-actions">
        <a class="btn" href="/neobrain/chat?project=${id}" style="padding:8px 16px;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;border:none;border-radius:8px;font-weight:600;text-decoration:none;font-size:0.85rem;white-space:nowrap">В IDE →</a>
        <details class="proj-more">
          <summary class="proj-more-summary" title="Дополнительные действия">⋯</summary>
          <div class="proj-more-menu">
            <a class="btn-ghost" href="/p/${id}/" target="_blank" rel="noopener" style="text-align:left">👁 Превью</a>
            <a class="btn-ghost" href="/api/projects/${id}/export" style="text-align:left">⬇ Скачать ZIP</a>
            <button class="btn-ghost memory-btn" data-id="${p.id}" data-name="${escapeHtml(p.name)}" style="text-align:left">🧠 Память</button>
            <button class="btn-ghost rollback-btn" data-id="${p.id}" style="text-align:left">↩️ Откатить</button>
            <button class="btn-danger delete-btn" data-id="${p.id}" data-name="${escapeHtml(p.name)}" style="text-align:left">🗑 Удалить</button>
          </div>
        </details>
      </div>
    </div>`;
  }

  function emptyState() {
    return `<div class="card" style="text-align:center;padding:48px 24px;grid-column:1/-1">
      <div style="font-size:3rem;margin-bottom:12px">✨</div>
      <h2 style="margin:0 0 10px;font-size:1.4rem">Пока нет проектов</h2>
      <p class="hint" style="max-width:440px;margin:0 auto 20px">Создайте первый проект и откройте IDE. Агент напишет код, покажет diff и сохранит версии.</p>
      <button type="button" class="btn" id="emptyCreateProjectBtn">+ Создать проект</button>
    </div>`;
  }

  function errorState(message) {
    return `<div class="card" style="text-align:center;padding:40px 24px;grid-column:1/-1">
      <div style="font-size:2.5rem;margin-bottom:12px">⚠️</div>
      <h2 style="margin:0 0 10px;font-size:1.2rem">Не удалось загрузить проекты</h2>
      <p class="hint" style="margin:0 0 18px">${escapeHtml(message)}</p>
      <a class="btn" href="/neobrain/login">Войти</a>
    </div>`;
  }

  function openCreateModal() {
    const modal = document.getElementById("createProjectModal");
    const name = document.querySelector('#projectForm input[name="name"]');
    const msg = document.getElementById("createMsg");
    if (!modal) return;
    if (msg) msg.textContent = "";
    modal.hidden = false;
    setTimeout(() => { if (name) name.focus(); }, 50);
  }

  function closeCreateModal() {
    const modal = document.getElementById("createProjectModal");
    if (modal) modal.hidden = true;
  }

  async function openMemory(id, name) {
    const modal = document.getElementById("memoryModal");
    const list = document.getElementById("memoryList");
    if (!modal || !list) return;
    list.innerHTML = '<p class="hint">Загрузка…</p>';
    modal.hidden = false;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(id)}/memory`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Ошибка загрузки");
      const memories = data.memories || [];
      if (!memories.length) {
        list.innerHTML = '<p class="hint">Пока ничего не запомнено. Агент добавит факты, когда вы расскажете о дизайне или правилах проекта.</p>';
        return;
      }
      list.innerHTML = memories.map((m) => `
        <div class="mem-row" style="display:flex;justify-content:space-between;align-items:flex-start;padding:12px;border-bottom:1px solid rgba(255,255,255,0.1);gap:10px">
          <div>
            <div style="font-size:0.9rem">${escapeHtml(m.content)}</div>
            <div style="font-size:0.7rem;opacity:0.5;margin-top:4px">${escapeHtml(m.category || "fact")} · ${escapeHtml(fmtDate(m.createdAt))}</div>
          </div>
          <button class="btn-ghost del-mem-btn" data-memid="${m.id}" data-projid="${id}" style="color:#ff8a80;padding:4px 8px;flex-shrink:0" title="Удалить факт">✕</button>
        </div>`).join("");
      list.querySelectorAll(".del-mem-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!confirm("Удалить этот факт из памяти?")) return;
          btn.disabled = true;
          try {
            const del = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.projid)}/memory/${encodeURIComponent(btn.dataset.memid)}`, { method: "DELETE" });
            if (!del.ok) throw new Error("Не удалось удалить");
            const row = btn.closest(".mem-row");
            if (row) row.remove();
          } catch (e) {
            if (window.showToast) showToast(e.message, "error");
            btn.disabled = false;
          }
        });
      });
    } catch (e) {
      list.innerHTML = `<p class="msg site-error">${escapeHtml(e.message)}</p>`;
    }
  }

  function wireRows(projects) {
    const box = document.getElementById("projectList");
    box.querySelectorAll(".memory-btn").forEach((btn) => {
      btn.addEventListener("click", () => openMemory(btn.dataset.id, btn.dataset.name));
    });
    box.querySelectorAll(".rollback-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Откатить последнее изменение? Текущая версия файлов будет заменена предыдущей.")) return;
        btn.disabled = true;
        try {
          const res = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.id)}/rollback`, { method: "POST" });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || "Не удалось откатить");
          if (window.showToast) showToast("Откат выполнен", "success");
          await loadProjects();
        } catch (e) {
          if (window.showToast) showToast(e.message, "error");
          btn.disabled = false;
        }
      });
    });
    box.querySelectorAll(".delete-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm(`Удалить проект «${btn.dataset.name}»? Файлы и история будут удалены.`)) return;
        btn.disabled = true;
        try {
          const res = await nbFetch(`/api/projects/${encodeURIComponent(btn.dataset.id)}`, { method: "DELETE" });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || "Не удалось удалить");
          await loadProjects();
        } catch (e) {
          if (window.showToast) showToast(e.message, "error");
          btn.disabled = false;
        }
      });
    });
  }

  async function loadProjects() {
    const box = document.getElementById("projectList");
    if (!box) return;
    try {
      const res = await fetch("/api/projects");
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        box.innerHTML = errorState(err.error || ("Ошибка " + res.status));
        return;
      }
      const data = await res.json();
      const projects = Array.isArray(data.projects) ? data.projects : [];
      if (!projects.length) {
        box.innerHTML = emptyState();
        const btn = document.getElementById("emptyCreateProjectBtn");
        if (btn) btn.addEventListener("click", openCreateModal);
        return;
      }
      box.innerHTML = projects.map(projectRow).join("");
      wireRows(projects);
    } catch (e) {
      box.innerHTML = errorState(e.message || "Ошибка сети");
    }
  }

  function init() {
    const openBtn = document.getElementById("openCreateModal");
    const closeBtn = document.getElementById("closeCreateModal");
    const modal = document.getElementById("createProjectModal");
    const form = document.getElementById("projectForm");
    const submit = document.getElementById("createProjectBtn");
    const msg = document.getElementById("createMsg");
    const memoryClose = document.getElementById("memoryCloseBtn");
    const memoryModal = document.getElementById("memoryModal");

    if (openBtn) openBtn.addEventListener("click", openCreateModal);
    if (closeBtn) closeBtn.addEventListener("click", closeCreateModal);
    if (modal) {
      modal.addEventListener("click", (e) => { if (e.target === modal) closeCreateModal(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCreateModal(); });
    }
    if (memoryClose) memoryClose.addEventListener("click", () => { if (memoryModal) memoryModal.hidden = true; });
    if (memoryModal) memoryModal.addEventListener("click", (e) => { if (e.target === memoryModal) memoryModal.hidden = true; });

    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = (form.querySelector('input[name="name"]').value || "").trim();
        if (!name) {
          if (msg) msg.textContent = "Введите название проекта";
          return;
        }
        if (submit) { submit.disabled = true; submit.textContent = "Создаю…"; }
        if (msg) msg.textContent = "";
        try {
          const res = await nbFetch("/api/projects", {
            method: "POST",
            body: JSON.stringify({ name, type: "static" }),
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || "Не удалось создать проект");
          const id = d.project && d.project.id;
          if (!id) throw new Error("Сервер не вернул id проекта");
          window.location.href = "/neobrain/chat?project=" + encodeURIComponent(id);
        } catch (err) {
          if (msg) msg.textContent = err.message || String(err);
          if (submit) { submit.disabled = false; submit.textContent = "Создать проект →"; }
        }
      });
    }

    loadProjects();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
