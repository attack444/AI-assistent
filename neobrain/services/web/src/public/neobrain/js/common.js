// Общие помощники фронта: CSRF-обёртка над fetch и логаут.
// Все изменяющие запросы (POST/DELETE) шлём через nbFetch — он добавит CSRF.
function getCookie(name) {
  return document.cookie.split("; ").find((c) => c.startsWith(name + "="))?.split("=")[1];
}

// Экранирование перед вставкой пользовательских данных (заявки, отзывы) в
// innerHTML через шаблонные строки — без этого имя/сообщение с <script> в
// админке выполнится в браузере админа (XSS через собственную форму сайта).
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}
window.escapeHtml = escapeHtml;

async function nbFetch(url, options = {}) {
  const opts = { headers: {}, ...options };
  opts.headers["Content-Type"] = "application/json";
  // Double-submit CSRF: отправляем тот же токен, что лежит в куки.
  opts.headers["X-CSRF-Token"] = getCookie("csrf") || "";
  const res = await fetch(url, opts);
  return res;
}

// Логаут (кнопка в шапке).
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await nbFetch("/api/auth/logout", { method: "POST" });
  location.href = "/neobrain";
});

window.nbFetch = nbFetch;

// =============================================================================
//  Бургер-меню (мобильные). До этого пункты навигации просто переносились на
//  новую строку flex-wrap'ом — у залогиненного admin в шапке 7 доп. ссылок,
//  и на узких экранах это «выступало» за пределы экрана. Теперь на мобильных
//  весь .topbar-menu скрыт и открывается по кнопке-бургеру.
// =============================================================================
(function initNavToggle() {
  const toggle = document.getElementById("navToggle");
  const menu = document.getElementById("topbarMenu");
  if (!toggle || !menu) return;

  toggle.addEventListener("click", () => {
    const isOpen = menu.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(isOpen));
  });

  // Закрыть меню, если экран расширили обратно до десктопа (иначе останется
  // "открытым" и подмешается в обычный ряд после ресайза).
  window.addEventListener("resize", () => {
    if (window.innerWidth > 880 && menu.classList.contains("open")) {
      menu.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
})();

// =============================================================================
//  Переключатель тем. "default" = без атрибута data-theme (берутся значения
//  :root из style.css сайта). Выбор хранится в куки на год — переживает визиты.
//  neobrain (в т.ч. страницы /neobrain/admin/*) и games — разные наборы тем.
// =============================================================================
const NB_THEME_SETS = {
  neobrain: [
    { value: "default", label: "Тёмная (по умолчанию)", color: "#818cf8" },
    { value: "nb-light", label: "Светлая", color: "#4f46e5" },
    { value: "nb-violet", label: "Фиолетовая", color: "#c084fc" },
  ],
  games: [
    { value: "default", label: "Nova (по умолчанию)", color: "#76b900" },
    { value: "synth", label: "Synth", color: "#ff2e97" },
    { value: "crt", label: "CRT", color: "#33ff66" },
  ],
};

function setCookie(name, value, days) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}

function applyTheme(site, value) {
  if (value === "default") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", value);
  setCookie(`nb_theme_${site}`, value, 365);
}

function initThemeSwitch() {
  const container = document.getElementById("themeSwitch");
  if (!container) return;
  const site = document.documentElement.dataset.themeSite || "neobrain";
  const themes = NB_THEME_SETS[site] || NB_THEME_SETS.neobrain;
  const current = document.documentElement.getAttribute("data-theme") || "default";

  container.innerHTML = themes
    .map(
      (t) =>
        `<button type="button" class="theme-dot" style="background:${t.color}" data-value="${t.value}" title="${t.label}" aria-pressed="${t.value === current}"></button>`
    )
    .join("");

  container.querySelectorAll(".theme-dot").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyTheme(site, btn.dataset.value);
      container
        .querySelectorAll(".theme-dot")
        .forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    });
  });
}
initThemeSwitch();

// =============================================================================
//  Колокольчик уведомлений (пока только 5mb2 GAMES — реальные данные из
//  последних опубликованных релизов/патчей/новостей, GET /games/api/updates).
//  "Непрочитанные" считаем по времени последнего открытия панели, храним в
//  localStorage — без сервера/аккаунта, но честно: до первого открытия
//  показываем реальное количество последних обновлений, не выдумываем цифру.
// =============================================================================
(function initNotifBell() {
  const btn = document.getElementById("notifBellBtn");
  const panel = document.getElementById("notifPanel");
  const badge = document.getElementById("notifBadge");
  const list = document.getElementById("notifList");
  if (!btn || !panel || !list) return;

  const SEEN_KEY = "nb_updates_seen_at";
  const KIND_LABEL = { announce: "Анонс", release: "Релиз", patch: "Патч", news: "Новость" };

  function fmtDate(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  }

  fetch("/games/api/updates")
    .then((r) => r.json())
    .then(({ updates }) => {
      if (!updates || !updates.length) {
        list.innerHTML = '<p class="hint" style="padding:8px">Обновлений пока нет.</p>';
        return;
      }
      const seenAt = Number(localStorage.getItem(SEEN_KEY) || 0);
      const unseenCount = updates.filter((u) => new Date(u.publishedAt).getTime() > seenAt).length;
      if (unseenCount > 0) {
        badge.textContent = String(unseenCount);
        badge.hidden = false;
      }
      list.innerHTML = updates
        .map(
          (u) => `<a class="notif-item" href="/games/game/${encodeURIComponent(u.gameSlug)}">
            <span class="notif-item-kind">${KIND_LABEL[u.kind] || u.kind} · ${escapeHtml(u.gameTitle)}</span>
            <div class="notif-item-title">${escapeHtml(u.title)}</div>
            <span class="notif-item-meta">${fmtDate(u.publishedAt)}</span>
          </a>`
        )
        .join("");
    })
    .catch(() => {
      list.innerHTML = '<p class="hint" style="padding:8px">Не удалось загрузить.</p>';
    });

  btn.addEventListener("click", () => {
    const opening = panel.hidden;
    panel.hidden = !panel.hidden;
    if (opening) {
      localStorage.setItem(SEEN_KEY, String(Date.now()));
      badge.hidden = true;
    }
  });
  document.addEventListener("click", (e) => {
    // btn.contains(e.target), не e.target !== btn: клик может попасть на бейдж
    // (дочерний <span> с числом) внутри кнопки — тогда e.target это span, не
    // сама кнопка, и панель закрывалась бы сразу же после открытия.
    if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) panel.hidden = true;
  });
})();

// =============================================================================
//  Кнопка "наверх" — на длинных страницах (каталог, релизы, обучение) неудобно
//  тянуться скроллом обратно к шапке/фильтрам. Показываем после прокрутки на
//  600px+, скрываем у самого верха.
// =============================================================================
(function initScrollTop() {
  const btn = document.getElementById("scrollTopBtn");
  if (!btn) return;

  let ticking = false;
  function update() {
    btn.hidden = window.scrollY < 600;
    ticking = false;
  }
  window.addEventListener("scroll", () => {
    if (!ticking) {
      requestAnimationFrame(update);
      ticking = true;
    }
  }, { passive: true });

  btn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
})();
