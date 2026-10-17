// =============================================================================
//  Меню игры: кнопка ☰ в шапке + оверлей с навигацией по 5mb2.
//
//  Зачем: игра — отдельная статика, у неё нет шапки сайта. Игрок не может
//  залогиниться, зайти в кабинет, посмотреть каталог — приходится выходить
//  с игры. Это меню решает проблему.
//
//  Как работает: при импорте модуль сам создаёт кнопку в .header-actions
//  и оверлей (position fixed). Ничего в HTML/CSS игры не меняется.
//
//  Зависимости: только стандартный fetch к /games-api/auth/me.
// =============================================================================
import sdk from "./platform-sdk-v2.js";

const IS_WEB = (sdk._realHost === "web" || sdk.host === "web");

// ОБЪЯВЛЕНИЯ ПЕРЕД ВЫЗОВОМ initGameMenu() — иначе TDZ.
// Модульный <script type="module"> грузится после DOMContentLoaded,
// значит initGameMenu() вызывает mountMenu() синхронно. Если let-объявления
// ниже — ensureOverlay() падает с "Cannot access before initialization".
let _overlay = null;
let _userCache = undefined; // undefined = ещё не спрашивали, null = гость
let _walletCache = undefined; // undefined = ещё не спрашивали, null = не загружен

// Не мешаем VK-версии: там своя навигация.
if (IS_WEB) initGameMenu();

function initGameMenu() {
  // Ждём DOM: index.html может загрузить нас до готовности контейнера.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountMenu);
  } else {
    mountMenu();
  }
}

// --- Стили (инлайн, не трогаем styles.css игры) ---------------------------
function injectStyles() {
  if (document.getElementById("gm-styles")) return;
  const style = document.createElement("style");
  style.id = "gm-styles";
  style.textContent = `
    .gm-btn { position: relative; }
    .gm-overlay {
      position: fixed; inset: 0; z-index: 9998;
      background: rgba(0,0,0,.75); backdrop-filter: blur(6px);
      display: none; align-items: flex-start; justify-content: flex-end;
      padding: 20px;
    }
    .gm-overlay.open { display: flex; }
    .gm-panel {
      background: linear-gradient(180deg, #1a3a52, #0c2138);
      border: 2px solid #ffd700;
      border-radius: 18px;
      max-width: 340px; width: 100%;
      padding: 22px 20px;
      box-shadow: 0 20px 50px rgba(0,0,0,.7);
      color: #f5f5f5; font-family: inherit;
    }
    .gm-head {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 16px;
    }
    .gm-title {
      color: #ffd700; font-size: 1.1rem; font-weight: 700;
    }
    .gm-close {
      background: transparent; border: none; color: #b8d4e8;
      font-size: 1.4rem; cursor: pointer; padding: 4px 8px; line-height: 1;
    }
    .gm-user {
      display: flex; flex-direction: column; gap: 4px;
      padding: 12px 14px; border-radius: 12px;
      background: rgba(255,255,255,.06);
      border: 1px solid rgba(255,255,255,.12);
      margin-bottom: 16px;
    }
    .gm-user-name { font-weight: 700; color: #fff; font-size: 1rem; }
    .gm-user-email { font-size: .82rem; color: #b8d4e8; opacity: .85; }
    .gm-guest { color: #b8d4e8; font-size: .9rem; }
    .gm-list { display: flex; flex-direction: column; gap: 8px; }
    .gm-item {
      display: flex; align-items: center; gap: 10px;
      padding: 11px 14px; border-radius: 10px;
      background: rgba(255,255,255,.05);
      border: 1px solid rgba(255,255,255,.10);
      color: #f5f5f5; text-decoration: none; font-size: .95rem;
      cursor: pointer; font-family: inherit; text-align: left;
      transition: background .12s, border-color .12s;
    }
    .gm-item:hover {
      background: rgba(255,215,0,.12);
      border-color: rgba(255,215,0,.5);
    }
    .gm-item-icon { font-size: 1.15rem; width: 1.4em; text-align: center; }
    .gm-item-primary {
      background: linear-gradient(135deg, #ffd700, #00b8d4);
      border-color: transparent; color: #04222e; font-weight: 700;
    }
    .gm-item-primary:hover { filter: brightness(1.08); }
    .gm-sep {
      height: 1px; background: rgba(255,255,255,.10);
      margin: 8px 0;
    }
    .gm-wallet {
      display: flex; align-items: center; justify-content: space-between;
      gap: 10px; flex-wrap: wrap;
      padding: 12px 14px; border-radius: 12px;
      background: linear-gradient(135deg, rgba(255,200,80,.12), rgba(0,0,0,0));
      border: 1px solid rgba(255,200,80,.35);
      margin-bottom: 16px;
    }
    .gm-wallet-label { color: #ffd700; font-weight: 600; font-size: .85rem; }
    .gm-wallet-balance { color: #fff; font-weight: 700; font-size: 1.15rem; }
    .gm-wallet-topup {
      color: #7fe1f4; text-decoration: none; font-size: .85rem; font-weight: 600;
    }
    .gm-wallet-topup:hover { color: #fff; }
    .gm-stats {
      margin-top: 16px;
      padding: 12px 14px;
      border-radius: 12px;
      background: rgba(255,255,255,.04);
      border: 1px solid rgba(255,255,255,.10);
    }
    .gm-stats-title {
      color: #7fe1f4; font-weight: 700; font-size: .85rem;
      margin-bottom: 10px;
    }
    .gm-stats-grid {
      display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
    }
    .gm-stat {
      display: flex; flex-direction: column;
      padding: 6px 8px; border-radius: 8px;
      background: rgba(0,0,0,.2);
    }
    .gm-stat-label {
      font-size: .72rem; opacity: .6; text-transform: uppercase;
      letter-spacing: .04em;
    }
    .gm-stat-value {
      font-size: 1.1rem; font-weight: 700; color: #ffd700;
      font-variant-numeric: tabular-nums;
    }
  `;
  document.head.appendChild(style);
}

// --- Вставка кнопки в .header-actions -------------------------------------
function injectButton() {
  if (document.getElementById("gm-btn")) return;
  const actions = document.querySelector(".header-actions");
  if (!actions) return;
  const btn = document.createElement("button");
  btn.id = "gm-btn";
  btn.className = "btn btn-icon gm-btn";
  btn.title = "Меню";
  btn.setAttribute("aria-label", "Открыть меню");
  btn.textContent = "☰";
  // Вставляем первой, чтобы была слева от pause/sound/chest/...
  actions.insertBefore(btn, actions.firstChild);
  btn.addEventListener("click", openMenu);
}

// --- Монтирование (после DOMContentLoaded) -------------------------------
function mountMenu() {
  injectStyles();
  injectButton();
  ensureOverlay();
}

// --- Оверлей -------------------------------------------------------------

function ensureOverlay() {
  if (_overlay) return _overlay;
  const ov = document.createElement("div");
  ov.id = "gm-overlay";
  ov.className = "gm-overlay";
  ov.addEventListener("click", (e) => {
    if (e.target === ov) closeMenu();
  });
  document.body.appendChild(ov);
  _overlay = ov;
  return ov;
}

function openMenu() {
  ensureOverlay();
  _overlay.innerHTML = renderContent();
  _overlay.classList.add("open");
  bindActions();

  // Обновляем auth, если ещё не знаем.
  const authReady = (_userCache === undefined)
    ? fetch("/games-api/auth/me", { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { _userCache = j && j.user ? j.user : null; })
        .catch(() => { _userCache = null; })
    : Promise.resolve();

  // После auth — если игрок залогинен, всегда подтягиваем свежий баланс
  // (мог измениться после обмена/пополнения).
  authReady.then(() => {
    if (!_userCache) {
      _walletCache = null;
      return;
    }
    return fetch("/games-api/me/wallet", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { _walletCache = j || null; })
      .catch(() => { _walletCache = null; });
  }).then(() => {
    if (_overlay.classList.contains("open")) {
      _overlay.innerHTML = renderContent();
      bindActions();
    }
  });
}

function closeMenu() {
  if (_overlay) _overlay.classList.remove("open");
}

// --- Разметка содержимого ------------------------------------------------
function renderContent() {
  const isAuth = !!_userCache;
  const u = _userCache || {};

  const userBlock = isAuth
    ? `<div class="gm-user">
         <div class="gm-user-name">👤 ${escapeHtml(u.displayName || u.email || "Игрок")}</div>
         ${u.email ? `<div class="gm-user-email">${escapeHtml(u.email)}</div>` : ""}
       </div>`
    : `<div class="gm-user">
         <div class="gm-guest">👋 Вы играете как гость. Войдите, чтобы сохранять рекорды под именем и получать жемчуг за донаты.</div>
       </div>`;

  // Блок 5MB2 кредитов (только если залогинен).
  const walletBlock = (isAuth && _walletCache !== undefined)
    ? `<div class="gm-wallet">
         <div class="gm-wallet-label">5MB2 кредиты</div>
         <div class="gm-wallet-balance">${(_walletCache ? _walletCache.balance : 0).toLocaleString("ru-RU")} <span style="opacity:.6;font-size:.85em">₡</span></div>
         <a class="gm-wallet-topup" href="/games/cabinet">Пополнить →</a>
       </div>`
    : "";

  const authItems = isAuth
    ? `<a class="gm-item gm-item-primary" href="/games/cabinet">
         <span class="gm-item-icon">👤</span><span>Личный кабинет</span>
       </a>
       <button type="button" class="gm-item" data-gm-action="logout">
         <span class="gm-item-icon">🚪</span><span>Выйти</span>
       </button>`
    : `<a class="gm-item gm-item-primary" href="/games/login">
         <span class="gm-item-icon">🔑</span><span>Войти / Зарегистрироваться</span>
       </a>`;

  // Читаем скрытые статы из DOM (main.js их обновляет).
  // #games-played, #best-tile, #moves, #combo — в шапке с .hidden-stat.
  const readStat = (id) => {
    const el = document.getElementById(id);
    return el ? (el.textContent || "0").trim() : "0";
  };
  const stats = {
    gamesPlayed: readStat("games-played"),
    bestTile: readStat("best-tile"),
    moves: readStat("moves"),
    combo: readStat("combo"),
  };

  const statsBlock = `
    <div class="gm-stats">
      <div class="gm-stats-title">📊 Статистика</div>
      <div class="gm-stats-grid">
        <div class="gm-stat"><div class="gm-stat-label">Партий</div><div class="gm-stat-value">${escapeHtml(stats.gamesPlayed)}</div></div>
        <div class="gm-stat"><div class="gm-stat-label">Плитка</div><div class="gm-stat-value">${escapeHtml(stats.bestTile)}</div></div>
        <div class="gm-stat"><div class="gm-stat-label">Ходы</div><div class="gm-stat-value">${escapeHtml(stats.moves)}</div></div>
        <div class="gm-stat"><div class="gm-stat-label">Серия</div><div class="gm-stat-value">${escapeHtml(stats.combo)}</div></div>
      </div>
    </div>
  `;

  return `
    <div class="gm-panel" role="dialog" aria-label="Меню игры">
      <div class="gm-head">
        <div class="gm-title">☰ Меню</div>
        <button type="button" class="gm-close" data-gm-action="close" aria-label="Закрыть">✕</button>
      </div>
      ${userBlock}
      ${walletBlock}
      <div class="gm-list">
        ${authItems}
        <div class="gm-sep"></div>
        <a class="gm-item" href="/games/catalog">
          <span class="gm-item-icon">🎮</span><span>Каталог игр</span>
        </a>
        <a class="gm-item" href="/games/releases">
          <span class="gm-item-icon">🚀</span><span>Релизы и патчи</span>
        </a>
        <a class="gm-item" href="/games">
          <span class="gm-item-icon">🏠</span><span>На сайт 5mb2</span>
        </a>
        <div class="gm-sep"></div>
        <button type="button" class="gm-item" data-gm-action="continue">
          <span class="gm-item-icon">▶️</span><span>Продолжить игру</span>
        </button>
      </div>
      ${statsBlock}
    </div>
  `;
}

// --- Обработчики внутри оверлея ------------------------------------------
function bindActions() {
  _overlay.querySelectorAll("[data-gm-action]").forEach((el) => {
    el.addEventListener("click", async () => {
      const act = el.getAttribute("data-gm-action");
      if (act === "close" || act === "continue") {
        closeMenu();
        return;
      }
      if (act === "logout") {
        try {
          const csrf = (document.cookie.match(/(?:^|; )csrf=([^;]*)/) || [])[1] || "";
          await fetch("/games-api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json", "X-CSRF-Token": decodeURIComponent(csrf) },
          });
        } catch (e) {}
        // Сбрасываем кэш и перезагружаем страницу — игра чисто перезапустится.
        _userCache = null;
        location.reload();
      }
    });
  });
}

// Простое экранирование, чтобы имя игрока не сломало разметку.
function escapeHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// --- Закрытие по Esc -----------------------------------------------------
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && _overlay && _overlay.classList.contains("open")) {
    closeMenu();
  }
});
