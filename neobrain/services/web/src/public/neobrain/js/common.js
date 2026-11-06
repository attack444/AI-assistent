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

// Логаут клиента NeoBrain (кнопка в шапке /neobrain/*).
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await nbFetch("/api/auth/logout", { method: "POST" });
  location.href = "/neobrain";
});

// Логаут ИГРОКА 5mb2 (кнопка в шапке /games/*). Отдельное API,
// отдельная кука nb_game_session, свой редирект на главную игр.
document.getElementById("gameLogoutBtn")?.addEventListener("click", async () => {
  try {
    await nbFetch("/games-api/auth/logout", { method: "POST" });
  } catch (e) { /* даже если упало — ведём на главную */ }
  location.href = "/games";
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
//  Яндекс.Метрика — событие цели: safeYmGoal("play"), safeYmGoal("register")…
//  Обёртка над window.ymGoal из head.ejs. Метрика грузится ТОЛЬКО после
//  согласия (cookie-баннер 152-ФЗ): если согласия нет или сниппет ещё не
//  инициализирован — вызов безопасно игнорируется (не создаёт _ymQueue —
//  это сделало бы цель «недосчитанной», т.к. init сработает позже и её съест).
//  Безопасно вызывать всегда: никогда не бросает исключений.
// =============================================================================
window.safeYmGoal = function safeYmGoal(goalId) {
  try {
    if (typeof window.ymGoal === "function") window.ymGoal(goalId);
  } catch (e) { /* Метрика не должна ломать фронт */ }
};

// Делегирование кликов по data-ym-goal: один слушатель на весь документ
// покрывает и текущие кнопки, и будущие (например, карточки игр из каталога).
// Работает на обоих сайтах (common.js подключается в foot.ejs для всех страниц).
document.addEventListener("click", function (evt) {
  var el = evt.target && evt.target.closest ? evt.target.closest("[data-ym-goal]") : null;
  if (el) {
    window.safeYmGoal(el.getAttribute("data-ym-goal"));
  }
});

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
  // neobrain: Auto (день/ночь), Тёмная, Светлая. Тёмная — дефолт;
  // Auto — явный выбор: днём light, ночью dark.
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

// Легаси-куки: default/nb-violet → auto; старые nb-* → актуальные значения.
function normalizeThemeValue(site, value) {
  if (site !== "neobrain") return value;
  if (value === "default" || value === "nb-violet") return "auto";
  if (value === "auto") return "auto";
  if (value === "nb-light" || value === "light") return "light";
  if (value === "nb-dark" || value === "dark") return "dark";
  return "dark";
}

// «День» для auto: 07:00–20:00 по локальному времени посетителя.
function isDaytime() {
  const h = new Date().getHours();
  return h >= 7 && h < 20;
}

// Значение из набора → фактический CSS-атрибут data-theme.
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
  const fallback = window.__nbThemeDefault === "light" ? "light" : "dark";
  const raw = m ? decodeURIComponent(m[1]) : (site === "neobrain" ? fallback : "default");
  return normalizeThemeValue(site, raw);
}

function applyTheme(site, value) {
  const v = normalizeThemeValue(site, value);
  const resolved = resolveTheme(site, v);
  document.documentElement.setAttribute("data-theme", resolved);
  setCookie(`nb_theme_${site}`, v, 365);
  window.dispatchEvent(new CustomEvent("nb-theme-change", { detail: { site, theme: resolved } }));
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
        `<button type="button" class="theme-dot" data-value="${t.value}" title="${t.label}" aria-label="${t.label}" aria-pressed="${t.value === current}"><span class="theme-dot-core" style="background:${t.color}"></span></button>`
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

// Auto-тема: раз в минуту проверяем границу 07:00/20:00. Только neobrain
// и только если пользователь явно выбрал Auto. Dark остаётся дефолтом.
setInterval(() => {
  const site = document.documentElement.dataset.themeSite || "neobrain";
  if (site !== "neobrain") return;
  if (readThemeCookie(site) === "auto") {
    const resolved = resolveTheme("neobrain", "auto");
    if (document.documentElement.getAttribute("data-theme") !== resolved) {
      document.documentElement.setAttribute("data-theme", resolved);
      window.dispatchEvent(new CustomEvent("nb-theme-change", { detail: { site, theme: resolved } }));
    }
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
  // Бейдж-счётчик — только для авторизованных. Гость не «просматривал»
  // обновления, и счётчик «10» для него ложный. Признак авторизации:
  // кнопка #logoutBtn рендерится в head.ejs только при user (см. шаблон).
  if (!document.getElementById("logoutBtn")) return;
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
//  CSS-часть: .js [data-reveal] {opacity:0;transform:...} + .in в style.css,
//  карточки внутри: .js .nb-reveal / .nb-reveal.in (ПУНКТ 3, Волна 8.1).
// =============================================================================
(function initReveal() {
  // Волна 8.1: защищённый вариант. Гарантируем, что контент НИКОГДА не останется
  // скрытым, даже если IntersectionObserver сломан/«замёрз» или common.js упал
  // на предыдущем коде. Показываем И родителя, И его карточки-детей
  // (CSS-скрытие карточек теперь только через .nb-reveal, см. style.css ПУНКТ 3).

  // Ключевой JS-гейт: CSS-правило `html.js.nb-reveal-ready [data-reveal]`
  // прячет секции ТОЛЬКО при этом классе. Класс ставится самой первой строкой —
  // если common.js не загрузился/упал, гейта нет и весь контент виден сразу
  // (страница никогда не выглядит «пустой», даже если анимация не отработала).
  document.documentElement.classList.add("nb-reveal-ready");

  const els = document.querySelectorAll("[data-reveal]");
  if (!els.length) return;

  // Карточки, которые CSS-правило .js .nb-reveal может прятать внутри секций.
  // ВАЖНО: для querySelectorAll на элементе child-комбинаторы (> .card) обязаны
  // идти через :scope, иначе браузер бросает SyntaxError и роняет initScrollFx —
  // а вместе с ним и страховку показа блоков (блоки ниже первого экрана навсегда
  // оставались opacity:0). Исправлено: :scope перед каждым ">".
  const kidSel = ":scope > .card, :scope > .showcase-card, :scope > .trust-item, :scope .how-grid > .how-step";
  const revealKids = (parent) => {
    parent.querySelectorAll(kidSel).forEach((kid) => {
      if (!kid.classList.contains("nb-reveal")) kid.classList.add("nb-reveal");
      if (!kid.classList.contains("in")) kid.classList.add("in");
    });
  };

  const show = (el) => {
    if (!el) return;
    if (!el.classList.contains("in")) el.classList.add("in");
    revealKids(el);
  };

  try {
    // Всегда проставляем --i (каскад), чтобы stagger-задержка была корректной
    // даже если initScrollFx не отработал.
    els.forEach((cont) => {
      cont.querySelectorAll(kidSel).forEach((kid, idx) => {
        kid.style.setProperty("--i", idx);
      });
    });

    if (!("IntersectionObserver" in window)) {
      els.forEach(show);
      return;
    }
    let io = null;
    try {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (e.isIntersecting) {
              show(e.target);
              io.unobserve(e.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
      );
    } catch (e) {
      io = null;
    }
    if (!io) {
      els.forEach(show);
      return;
    }
    els.forEach((el) => {
      try { io.observe(el); } catch (e) { show(el); }
    });

    // Страховка 1: блоки, уже находящиеся в зоне видимости, показываем сразу —
    // даже если IO «замёрз» и не отдал первый кадр.
    setTimeout(() => {
      els.forEach((el) => {
        try { if (el.getBoundingClientRect().top < window.innerHeight) show(el); } catch (e) { /* ignore */ }
      });
    }, 700);

    // Страховка 2: если какой-то блок так и не показался (например, IO «замёрз»
    // или IntersectionObserver отсутствует) — принудительно показываем все, у
    // которых нет .in. Раньше условие срабатывало только когда НИ ОДНОГО .in нет,
    // поэтому один показанный hero-demo навсегда блокировал страховку остальных.
    let scrolled = false;
    window.addEventListener("scroll", () => { scrolled = true; }, { passive: true, once: true });
    // Показываем страховочные блоки порциями по кадрам: один большой forceAll
    // на сотне карточек давал длинную задачу 300+ мс и портил INP/LCP.
    let forceIdx = 0;
    const forceAll = () => {
      const end = Math.min(forceIdx + 6, els.length);
      for (; forceIdx < end; forceIdx++) {
        const el = els[forceIdx];
        if (!el.classList.contains("in")) show(el);
      }
      if (forceIdx < els.length) requestAnimationFrame(forceAll);
    };
    setTimeout(() => { if (scrolled) forceAll(); }, 2000);
    setTimeout(forceAll, 6000);
  } catch (err) {
    els.forEach(show);
  }
})();


// =============================================================================
//  ПУНКТ 3 (добавлено Roo): stagger-каскад карточек + параллакс hero.
//  CSS-часть — блок "ПУНКТ 3" в конце style.css (neo_scroll.css).
// =============================================================================
(function initScrollFx() {
  // ---- Stagger: нумеруем карточки внутри [data-reveal] переменной --i ----
  // (идентичный kidSel — тот же каскад, что в initReveal; значения одинаковые,
  //  так что перезапись безопасна, а если initReveal отработал раньше — ничего)
  const containers = document.querySelectorAll("[data-reveal]");
  containers.forEach((cont) => {
    // ВАЖНО: тот же невалидный селектор без :scope здесь бросал SyntaxError и
    // ронял каскад. Исправлено: :scope перед каждым child-комбинатором.
    const kids = cont.querySelectorAll(
      ":scope > .card, :scope > .showcase-card, :scope > .trust-item, :scope .how-grid > .how-step"
    );
    kids.forEach((kid, idx) => kid.style.setProperty("--i", idx));
  });

  // ---- Параллакс hero при скролле ----
  // Применяем только на страницах с hero-demo/hero и на десктопе.
  const heroDemo = document.querySelector(".hero-demo");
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

// =============================================================================
//  C1 (Roo): «живые цифры» — числа в .case-metric b доезжают до значения
//  при появлении блока в зоне видимости. Формат сохраняем: префикс («+»),
//  число, суффикс («%», « лидов», « мин», « вечер»).
//  Без JS: текст остаётся статичным, ничего не ломается.
// =============================================================================
(function initCountUp() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!("IntersectionObserver" in window)) return;

  const els = document.querySelectorAll(".case-metric b, [data-count-up]");
  if (!els.length) return;

  // Разбор строки на { prefix, value, suffix, decimals }. Ищем ПЕРВОЕ число
  // (с опциональным знаком) — этого достаточно для «+23%», «17 лидов», «4 мин».
  const parse = (raw) => {
    const s = String(raw || "").replace(/\s+/g, " ").trim();
    const m = s.match(/^([^\d\-+]*)([+\-]?\d+(?:[.,]\d+)?)(.*)$/);
    if (!m) return null;
    const numStr = m[2].replace(",", ".");
    const value = parseFloat(numStr);
    if (!Number.isFinite(value)) return null;
    const decimals = (numStr.split(".")[1] || "").length;
    return { prefix: m[1], value, suffix: m[3], decimals };
  };

  // Анимация одного элемента от 0 до value за ~1000 мс с easeOutCubic.
  const animate = (el, info) => {
    const dur = 900;
    const t0 = performance.now();
    const fmt = (n) => {
      const rounded = info.decimals
        ? n.toFixed(info.decimals)
        : Math.round(n).toString();
      // Пробел-разделитель разрядов (4 704, 98 765)
      const withGap = info.decimals
        ? rounded
        : rounded.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
      return info.prefix + withGap + info.suffix;
    };
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(info.value * eased);
      if (k < 1) requestAnimationFrame(step);
      else el.textContent = fmt(info.value);
    };
    requestAnimationFrame(step);
  };

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const el = e.target;
        const info = parse(el.dataset.countOriginal || el.textContent);
        if (!info) { io.unobserve(el); return; }
        el.dataset.countOriginal = el.textContent;
        // Стартуем с «нуля в формате» — чтобы ширина блока не прыгала.
        el.textContent =
          info.prefix + (info.decimals ? (0).toFixed(info.decimals) : "0") + info.suffix;
        animate(el, info);
        io.unobserve(el);
      });
    },
    { threshold: 0.4 }
  );

  els.forEach((el) => io.observe(el));
})();

// Escape закрывает любые открытые модалки (IDE, проекты).
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  document.querySelectorAll(".ide-modal-overlay:not([hidden]), .modal-overlay:not([hidden])").forEach((modal) => {
    modal.hidden = true;
  });
});

// Фокус-трап для модалок: Tab не уходит за пределы открытого диалога,
// а после закрытия фокус возвращается на элемент, который его открыл.
(function initModalFocusTrap() {
  const MODAL_SELECTOR = ".ide-modal-overlay, .modal-overlay";
  const FOCUSABLE_SELECTOR = [
    "a[href]", "area[href]", "button:not([disabled])",
    'input:not([disabled]):not([type="hidden"])', "select:not([disabled])",
    "textarea:not([disabled])", "iframe", "object", "embed",
    '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]',
  ].join(",");

  function visibleModal() {
    return Array.from(document.querySelectorAll(MODAL_SELECTOR))
      .filter((m) => !m.hidden && m.getClientRects().length > 0)
      .pop() || null;
  }

  function focusable(modal) {
    return Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR))
      .filter((el) => el.getClientRects().length > 0 && el.getAttribute("aria-hidden") !== "true");
  }

  let lastFocused = null;
  const modalObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const modal = mutation.target;
      if (!(modal instanceof Element) || !modal.matches(MODAL_SELECTOR)) continue;
      if (mutation.attributeName !== "hidden") continue;
      if (!modal.hidden) {
        if (document.activeElement && !modal.contains(document.activeElement)) {
          lastFocused = document.activeElement;
        }
        setTimeout(() => {
          if (modal.hidden) return;
          const first = focusable(modal)[0];
          if (first) first.focus();
        }, 40);
      } else if (lastFocused && typeof lastFocused.focus === "function" && lastFocused.isConnected) {
        lastFocused.focus();
        lastFocused = null;
      }
    }
  });

  document.querySelectorAll(MODAL_SELECTOR).forEach((modal) => {
    modalObserver.observe(modal, { attributes: true, attributeFilter: ["hidden"] });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const modal = visibleModal();
    if (!modal) return;
    const list = focusable(modal);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (!modal.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
})();
