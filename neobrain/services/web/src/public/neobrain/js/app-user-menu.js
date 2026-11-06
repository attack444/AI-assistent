// =============================================================================
//  Поиск (⌘K), уведомления и меню аккаунта для app-shell (2026-10-27).
//  Раньше: input[readonly] без обработчика, колокольчик без действия,
//  аватар — просто div. Здесь всё это становится рабочим.
// =============================================================================
(function () {
  "use strict";

  // opts обязателен: logout — POST, а не GET (иначе 404 и сессия остаётся).
  const api = (url, opts = {}) => (window.nbFetch
    ? window.nbFetch(url, opts)
    : fetch(url, { credentials: "same-origin", ...opts }));

  // ---------------- Общие стили-хелперы ----------------
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }

  function closeAll(except) {
    document.querySelectorAll(".ux-pop, .ux-overlay").forEach((n) => {
      if (n !== except) n.hidden = true;
    });
  }

  // =========================================================================
  //  1. Поиск: модалка по ⌘K / Ctrl+K / клику по полю в топбаре
  // =========================================================================
  const trigger = document.getElementById("appSearchInput");
  if (trigger) {
    // 2026-10-30: поиск больше НЕ открывает модалку.
    // Раньше по клику на поле появлялось отдельное окно с «Введите минимум
    // 2 символа» — это выглядело как отдельная страница и мешало. Теперь поле
    // в шапке работает как обычный поиск: под ним раскрывается список.
    const wrap = trigger.closest(".app-search") || trigger.parentElement;
    if (wrap) wrap.classList.add("app-search--live");
    const panel = el("div", "app-search-panel");
    panel.hidden = true;
    const results = el("div", "app-search-results");
    panel.appendChild(results);
    if (wrap) wrap.appendChild(panel);

    const input = trigger;             // ввод — в самом поле шапки
    let items = [];
    let active = 0;
    let timer = null;

    const HINT = "Начните вводить: сайты, отчёты, история агента, разделы";
    const close = () => { panel.hidden = true; };
    const hint = () => { results.innerHTML = '<div class="ux-empty">' + HINT + "</div>"; };
    const open = () => {
      if (typeof closeAll === "function") closeAll(null);
      panel.hidden = false;
      if (!items.length) hint();
    };

    async function search(q) {
      if (q.trim().length < 2) {
        hint();
        items = [];
        return;
      }
      results.innerHTML = '<div class="ux-empty">Ищу…</div>';
      try {
        const r = await api("/api/search?q=" + encodeURIComponent(q));
        const data = await r.json();
        items = data.results || [];
        active = 0;
        render();
      } catch (e) {
        results.innerHTML = '<div class="ux-empty">Поиск недоступен</div>';
      }
    }

    function render() {
      if (!items.length) {
        results.innerHTML = '<div class="ux-empty">Ничего не найдено</div>';
        return;
      }
      results.innerHTML = "";
      let lastGroup = "";
      items.forEach((it, i) => {
        if (it.group !== lastGroup) {
          results.appendChild(el("div", "ux-group", it.group));
          lastGroup = it.group;
        }
        const row = el("a", "ux-result" + (i === active ? " is-active" : ""));
        row.href = it.url;
        row.innerHTML = `<span class="ux-result-title">${escapeHtml(it.title)}</span>` +
          (it.subtitle ? `<span class="ux-result-sub">${escapeHtml(it.subtitle)}</span>` : "");
        row.addEventListener("mouseenter", () => { active = i; paint(); });
        results.appendChild(row);
      });
      paint();
    }

    function paint() {
      results.querySelectorAll(".ux-result").forEach((n, i) => n.classList.toggle("is-active", i === active));
      const cur = results.querySelector(".ux-result.is-active");
      if (cur) cur.scrollIntoView({ block: "nearest" });
    }

    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => search(input.value), 220);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
      else if (e.key === "Enter") {
        const cur = items[active];
        if (cur) { e.preventDefault(); window.location.href = cur.url; }
      } else if (e.key === "Escape") { close(); }
    });

    // Клик мимо поля — закрыть список (поведение обычного поиска).
    document.addEventListener("click", (e) => {
      if (wrap && !wrap.contains(e.target)) close();
    });
    // Ctrl/⌘+K — фокус в поле поиска, без отдельного окна.
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.focus();
      }
      if (e.key === "Escape") close();
    });
    trigger.addEventListener("focus", open);
    trigger.addEventListener("click", open);
    if (wrap) wrap.addEventListener("click", open);
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // =========================================================================
  //  2. Уведомления: колокольчик → панель с последними событиями
  // =========================================================================
  const bell = document.getElementById("appNotifBtn");
  if (bell) {
    const panel = el("div", "ux-pop ux-notif");
    panel.hidden = true;
    panel.innerHTML = '<div class="ux-pop-head">Уведомления</div><div class="ux-pop-body" id="uxNotifBody"><div class="ux-empty">Загружаю…</div></div>';
    document.body.appendChild(panel);

    const badge = el("span", "ux-badge", "");
    badge.hidden = true;
    bell.appendChild(badge);

    const SEEN_KEY = "nb_notif_seen_at";
    const fmt = (d) => new Date(d).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

    async function load() {
      try {
        const r = await api("/api/notifications");
        const data = await r.json();
        const items = data.items || [];
        const body = panel.querySelector("#uxNotifBody");
        if (!items.length) {
          body.innerHTML = '<div class="ux-empty">Пока пусто. Здесь появятся деплои и платежи.</div>';
          badge.hidden = true;
          return;
        }
        const seenAt = Number(localStorage.getItem(SEEN_KEY) || 0);
        const unseen = items.filter((i) => new Date(i.createdAt).getTime() > seenAt).length;
        if (unseen) { badge.textContent = unseen > 9 ? "9+" : unseen; badge.hidden = false; }
        else badge.hidden = true;
        body.innerHTML = "";
        items.forEach((it) => {
          const row = el("a", "ux-notif-item ux-" + it.type);
          row.href = it.url;
          row.innerHTML = `<span class="ux-notif-title">${escapeHtml(it.title)}</span>
            <span class="ux-notif-text">${escapeHtml(it.text || "")}</span>
            <span class="ux-notif-date">${fmt(it.createdAt)}</span>`;
          body.appendChild(row);
        });
      } catch (e) {
        panel.querySelector("#uxNotifBody").innerHTML = '<div class="ux-empty">Не удалось загрузить</div>';
      }
    }

    bell.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAll(panel);
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        const rect = bell.getBoundingClientRect();
        panel.style.top = rect.bottom + 8 + "px";
        panel.style.right = Math.max(12, window.innerWidth - rect.right) + "px";
        load();
        localStorage.setItem(SEEN_KEY, String(Date.now()));
      }
    });
    document.addEventListener("click", (e) => { if (!panel.contains(e.target) && e.target !== bell) panel.hidden = true; });
  }

  // =========================================================================
  //  3. Меню аккаунта: аватар → профиль/баланс/помощь/выход
  // =========================================================================
  const avatar = document.getElementById("appAvatarBtn");
  if (avatar) {
    const isGuest = avatar.dataset.auth === "0";
    const menu = el("div", "ux-pop ux-account");
    menu.hidden = true;
    menu.innerHTML = isGuest
      ? `<div class="ux-pop-head" id="uxAccountName">Гостевой режим</div>
         <a class="ux-menu-item" href="/login">→ Войти в NeoBrain</a>
         <a class="ux-menu-item" href="/neobrain/plans">💎 Тарифы</a>
         <a class="ux-menu-item" href="/help">❔ Помощь</a>`
      : `<div class="ux-pop-head" id="uxAccountName">Аккаунт</div>
         <a class="ux-menu-item" href="/neobrain/profile">⚙️ Настройки</a>
         <a class="ux-menu-item" href="/neobrain/balance">💳 Баланс и тариф</a>
         <a class="ux-menu-item" href="/neobrain/plans">💎 Тарифы</a>
         <a class="ux-menu-item" href="/neobrain/reports">📊 Отчёты</a>
         <a class="ux-menu-item" href="/neobrain/workspace">👥 Команда</a>
         <a class="ux-menu-item" href="/neobrain/integrations">🔌 Интеграции</a>
         <a class="ux-menu-item" href="/neobrain/faq">❔ Помощь</a>
         <button type="button" class="ux-menu-item ux-menu-danger" id="uxLogout">Выйти</button>`;
    document.body.appendChild(menu);

    avatar.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAll(menu);
      menu.hidden = !menu.hidden;
      if (!menu.hidden) {
        const rect = avatar.getBoundingClientRect();
        menu.style.top = rect.bottom + 8 + "px";
        menu.style.right = Math.max(12, window.innerWidth - rect.right) + "px";
      }
    });
    menu.querySelector("#uxLogout")?.addEventListener("click", async () => {
      try { await api("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
      window.location.href = "/neobrain/login";
    });
    document.addEventListener("click", (e) => { if (!menu.contains(e.target) && e.target !== avatar) menu.hidden = true; });
  }
})();
