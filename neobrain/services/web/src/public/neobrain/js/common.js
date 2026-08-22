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
//  VK Pixel (Top.Mail.Ru) — событие цели: tmrGoal("login"), tmrGoal("register").
//  Безопасно вызывать всегда: если пиксель не вставлен (нет VK_PIXEL_ID) или
//  code.js ещё не загрузился, _tmr — это массив, push просто накопится и будет
//  обработан после загрузки. Ошибки не должны ломать остальной фронт.
// =============================================================================
window.tmrGoal = function tmrGoal(goalId) {
  try {
    if (typeof window._tmr !== "undefined" && window._tmr.push) {
      window._tmr.push({ type: "reachGoal", id: goalId });
    }
  } catch (e) { /* пиксель не должен ломать фронт */ }
};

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
  // neobrain: Авто (день/ночь) / Тёмная / Светлая. Раньше было 3 темы, из
  // которых 2 были почти одинаковыми (nb-dark и nb-violet — обе тёмные).
  // Вместо фиолетовой теперь «Авто»: днём — светлая, вечером и ночью — тёмная.
  neobrain: [
    { value: "auto", label: "Авто (день/ночь)", color: "#22d3ee" },
    { value: "dark", label: "Тёмная", color: "#818cf8" },
    { value: "light", label: "Светлая", color: "#e2e8f0" },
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

// Легаси-куки из старого переключателя (3 темы: default/nb-light/nb-violet)
// → новый набор (auto/dark/light). Для games значения не меняются.
function normalizeThemeValue(site, value) {
  if (site !== "neobrain") return value;
  if (value === "default" || value === "nb-violet") return "auto";
  if (value === "nb-light") return "light";
  if (value === "nb-dark") return "dark";
  return value;
}

// «День» = 07:00–20:00 по локальному времени посетителя.
function isDaytime() {
  const h = new Date().getHours();
  return h >= 7 && h < 20;
}

// Значение из набора → фактический CSS-атрибут data-theme.
// neobrain: auto→nb-light/nb-dark по времени суток, dark→nb-dark, light→nb-light.
// games: значение как есть, "default" → без атрибута (стили :root).
function resolveTheme(site, value) {
  if (site === "neobrain") {
    const v = normalizeThemeValue(site, value);
    if (v === "auto") return isDaytime() ? "nb-light" : "nb-dark";
    return v === "light" ? "nb-light" : "nb-dark";
  }
  return value === "default" ? "default" : value;
}

function readThemeCookie(site) {
  const m = document.cookie.match(new RegExp("(?:^|; )nb_theme_" + site + "=([^;]*)"));
  const raw = m ? decodeURIComponent(m[1]) : (site === "neobrain" ? "auto" : "default");
  return normalizeThemeValue(site, raw);
}

function applyTheme(site, value) {
  const v = normalizeThemeValue(site, value);
  const resolved = resolveTheme(site, v);
  if (resolved === "default") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", resolved);
  setCookie(`nb_theme_${site}`, v, 365);
}

function initThemeSwitch() {
  const container = document.getElementById("themeSwitch");
  if (!container) return;
  const site = document.documentElement.dataset.themeSite || "neobrain";
  const themes = NB_THEME_SETS[site] || NB_THEME_SETS.neobrain;
  const current = readThemeCookie(site);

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

// Авто-тема «день/ночь»: раз в минуту проверяем, не пора ли переключиться
// (граница 07:00/20:00). Только для neobrain и только если выбрано «Авто».
setInterval(() => {
  const site = document.documentElement.dataset.themeSite || "neobrain";
  if (site !== "neobrain") return;
  if (readThemeCookie(site) === "auto") {
    document.documentElement.setAttribute("data-theme", resolveTheme("neobrain", "auto"));
  }
}, 60000);

// =============================================================================
//  Бейдж-счётчик на колокольчике 🔔 (сам колокольчик — обычная ссылка на
//  /games/updates, см. head.ejs, работает без единой строчки JS). Это —
//  необязательное украшение: если fetch не выполнится (JS отключён,
//  сеть моргнула) — колокольчик как ссылка всё равно откроет реальную
//  страницу со всеми обновлениями, ничего не сломается.
// =============================================================================
(function initNotifBadge() {
  const badge = document.getElementById("notifBadge");
  if (!badge) return;
  const SEEN_KEY = "nb_updates_seen_at";

  fetch("/games/api/updates")
    .then((r) => r.json())
    .then(({ updates }) => {
      if (!updates || !updates.length) return;
      const seenAt = Number(localStorage.getItem(SEEN_KEY) || 0);
      const unseenCount = updates.filter((u) => new Date(u.publishedAt).getTime() > seenAt).length;
      if (unseenCount > 0) {
        badge.textContent = String(unseenCount);
        badge.hidden = false;
      }
    })
    .catch(() => {});

  // Открыли страницу обновлений — считаем всё увиденным на будущее.
  if (location.pathname === "/games/updates") {
    localStorage.setItem(SEEN_KEY, String(Date.now()));
  }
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

// =============================================================================
//  Появление блоков при прокрутке (data-reveal). Работает только если на <html>
//  стоит класс "js" (его добавляет head.ejs) — без JS контент просто видим.
//  CSS-часть: .js [data-reveal] {opacity:0;transform:...} + .in — в style.css.
// =============================================================================
(function initReveal() {
  const els = document.querySelectorAll("[data-reveal]");
  if (!els.length) return;
  if (!("IntersectionObserver" in window)) {
    els.forEach((el) => el.classList.add("in"));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
  );
  els.forEach((el) => io.observe(el));
})();


// =============================================================================
//  ПУНКТ 3 (добавлено Roo): stagger-каскад карточек + параллакс hero.
//  CSS-часть — блок "ПУНКТ 3" в конце style.css (neo_scroll.css).
// =============================================================================
(function initScrollFx() {
  // ---- Stagger: нумеруем карточки внутри [data-reveal] переменной --i ----
  const containers = document.querySelectorAll("[data-reveal]");
  containers.forEach((cont) => {
    const kids = cont.querySelectorAll(
      "> .card, > .showcase-card, > .trust-item, .how-grid > .how-step"
    );
    kids.forEach((kid, idx) => kid.style.setProperty("--i", idx));
  });

  // ---- Параллакс hero при скролле ----
  // Применяем только на страницах с hero-demo/hero и на десктопе.
  const heroDemo = document.querySelector(".hero-demo");
  const heroBlob = document.querySelector(".hero::after") || null;
  if (!heroDemo) return;
  if (window.matchMedia("(hover: none)").matches) return; // тач — не нужно
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const demo = heroDemo;
  let ticking = false;
  function update() {
    const y = window.scrollY;
    if (y < 80) {
      // hero виден: лёгкий параллакс-сдвиг вверх при прокрутке
      const k = Math.min(y / 300, 1); // 0..1
      demo.style.setProperty("--py", (-k * 26).toFixed(1) + "px");
      demo.style.setProperty("--px", "0px");
      document.documentElement.style.setProperty("--p2y", (k * 18).toFixed(1) + "px");
      document.documentElement.style.setProperty("--p2x", "0px");
    } else {
      demo.style.setProperty("--py", "-26px");
      demo.style.setProperty("--px", "0px");
      document.documentElement.style.setProperty("--p2y", "18px");
      document.documentElement.style.setProperty("--p2x", "0px");
    }
    ticking = false;
  }
  window.addEventListener("scroll", () => {
    if (!ticking) {
      requestAnimationFrame(update);
      ticking = true;
    }
  }, { passive: true });
  update();
})();



// =============================================================================
//  ПУНКТ 5 (добавлено Roo): ripple-волна при клике на кнопки.
//  CSS-часть — блок "ПУНКТ 5" в конце style.css.
// =============================================================================
(function initRipple() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (window.matchMedia("(hover: none)").matches) return; // тач — ripple не нужен

  const btns = document.querySelectorAll(".btn, .btn-ghost, .btn-cta, .btn-danger");
  if (!btns.length) return;

  btns.forEach((btn) => {
    btn.addEventListener("click", function (e) {
      const rect = btn.getBoundingClientRect();
      const d = Math.max(rect.width, rect.height);
      const ink = document.createElement("span");
      ink.className = "ripple-ink";
      ink.style.width = ink.style.height = d + "px";
      ink.style.left = e.clientX - rect.left - d / 2 + "px";
      ink.style.top = e.clientY - rect.top - d / 2 + "px";
      btn.appendChild(ink);
      ink.addEventListener("animationend", () => ink.remove());
    });
  });
})();




/* ПУНКТ 6 v3: initAtmosphere — аврора-меш + световое окно (neobrain) */
const initAtmosphere = (function () {
  if (!document.body) return;
  if (document.querySelector(".nb-aurora")) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const noHover = window.matchMedia("(hover: none)").matches;
  const wrap = document.body;
  function mk(cls) {
    const el = document.createElement("div");
    el.className = cls;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  const aurora = mk("nb-aurora");
  const glow = mk("nb-glow");
  const spot = mk("nb-spot");
  const vignette = mk("nb-vignette");
  wrap.appendChild(aurora);
  wrap.appendChild(glow);
  wrap.appendChild(spot);
  wrap.appendChild(vignette);
  requestAnimationFrame(function () {
    aurora.classList.add("is-on");
    vignette.classList.add("is-on");
  });
  if (reduce || noHover) return;
  let raf = 0;
  let cx = window.innerWidth / 2;
  let cy = window.innerHeight * 0.3;
  function glowTick() {
    raf = 0;
    glow.style.setProperty("--gx", cx + "px");
    glow.style.setProperty("--gy", cy + "px");
    glow.classList.add("is-on");
  }
  window.addEventListener("pointermove", function (e) {
    cx += (e.clientX - cx) * 0.14;
    cy += (e.clientY - cy) * 0.14;
    spot.style.setProperty("--sx", e.clientX + "px");
    spot.style.setProperty("--sy", e.clientY + "px");
    spot.classList.add("is-on");
    if (!raf) raf = requestAnimationFrame(glowTick);
  }, { passive: true });
  document.addEventListener("mouseleave", function () {
    spot.classList.remove("is-on");
    glow.classList.remove("is-on");
  });
  window.addEventListener("blur", function () {
    spot.classList.remove("is-on");
    glow.classList.remove("is-on");
  });
})();
