// =============================================================================
//  Кошелёк 5MB2 кредитов в интерфейсе игры.
//
//  Добавляет в Сокровищницу (chest-modal) новую секцию «5MB2 кредиты»:
//    - Баланс ₡ (если игрок залогинен, иначе «Войдите»)
//    - Быстрые кнопки обмена ₡ → 🦪
//    - Кнопка «Пополнить» → /games/cabinet (там полноценный кошелёк)
//
//  Не трогает main.js и HTML игры — всё создаётся из JS, вставляется в
//  готовую .chest-modal рядом с секциями «Обмен очков» и «Донат».
//
//  Работает только на web-платформе (VK — своя механика через VK Storage).
// =============================================================================
import sdk from "./platform-sdk-v2.js";

const IS_WEB = (sdk._realHost === "web" || sdk.host === "web");
if (IS_WEB) init();

function init() {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
}

// Кэш состояния кошелька (обновляется при каждом открытии Сокровищницы).
let _wallet = null;
let _walletLoaded = false;
let _isAuth = false;

// Курс: должен совпадать с gameWalletController.COINS_TO_PEARLS_RATE.
const RATE = 10;

function csrfToken() {
  try {
    const m = document.cookie.match(/(?:^|; )csrf=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : "";
  } catch { return ""; }
}

function escapeHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

async function fetchAuth() {
  try {
    const r = await fetch("/games-api/auth/me", { credentials: "same-origin" });
    if (!r.ok) { _isAuth = false; return; }
    const j = await r.json();
    _isAuth = !!(j && j.user);
  } catch { _isAuth = false; }
}

async function fetchWallet() {
  try {
    const r = await fetch("/games-api/me/wallet", { credentials: "same-origin" });
    if (!r.ok) { _wallet = null; return; }
    _wallet = await r.json();
  } catch { _wallet = null; }
}

// --- Разметка секции «5MB2 кредиты» ---------------------------------------
function renderSection() {
  const balance = _wallet ? _wallet.balance : 0;
  const canExchange100 = _isAuth && balance >= 100;
  const canExchangeAll = _isAuth && balance >= 10;

  const balanceLine = _isAuth
    ? `<div style="display:flex;align-items:baseline;gap:8px;margin-bottom:12px">
         <span style="font-size:1.6rem;font-weight:700;color:#ffd700">${balance.toLocaleString("ru-RU")}</span>
         <span style="opacity:.7">₡</span>
       </div>`
    : `<p class="exchange-note" style="margin-bottom:12px">
         👋 Войдите, чтобы пополнять и обменивать кредиты.
       </p>`;

  const buttons = _isAuth
    ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
         <button type="button" class="btn btn-primary" data-wallet-action="exchange-100" ${canExchange100 ? "" : "disabled"}>
           Обменять 100 ₡ → 1 000 🦪
         </button>
         <button type="button" class="btn btn-secondary" data-wallet-action="exchange-all" ${canExchangeAll ? "" : "disabled"}>
           Обменять всё
         </button>
       </div>
       <a href="/games/cabinet" class="btn btn-ghost" style="display:inline-block;width:100%;text-align:center;text-decoration:none">
         💰 Пополнить кредиты
       </a>`
    : `<a href="/games/login" class="btn btn-primary" style="display:block;width:100%;text-align:center;text-decoration:none">
         Войти и пополнить
       </a>`;

  return `
    <div class="chest-section" id="wallet-section">
      <div class="chest-head">
        <span class="chest-title">💳 5MB2 кредиты</span>
        <span class="hint" style="font-size:.8rem;opacity:.7">1 ₡ = ${RATE} 🦪</span>
      </div>
      ${balanceLine}
      ${buttons}
      <p id="wallet-msg" class="hint" style="min-height:1.2em;margin-top:8px;font-size:.85rem;color:#ff8a80"></p>
    </div>
  `;
}

// --- Вставка в Сокровищницу ----------------------------------------------
function injectSection() {
  const modal = document.querySelector("#chest-modal .chest-modal");
  if (!modal) return false;
  if (document.getElementById("wallet-section")) return true;

  // Ищем секцию «Донат» — вставим прямо перед ней.
  const sections = Array.from(modal.querySelectorAll(".chest-section"));
  const donateSection = sections.find((s) => {
    const t = s.querySelector(".chest-title");
    return t && /донат|donate/i.test(t.textContent || "");
  });
  if (!donateSection) return false;

  const wrap = document.createElement("div");
  wrap.innerHTML = renderSection();
  const sectionEl = wrap.firstElementChild;
  donateSection.parentNode.insertBefore(sectionEl, donateSection);
  bindActions(sectionEl);
  return true;
}

// --- Обработчики внутри секции -------------------------------------------
function bindActions(sectionEl) {
  sectionEl.querySelectorAll("[data-wallet-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.getAttribute("data-wallet-action");
      if (act === "exchange-100") return exchange(100);
      if (act === "exchange-all") return exchange(_wallet ? _wallet.balance : 0);
    });
  });
}

function setMsg(text, color) {
  const m = document.getElementById("wallet-msg");
  if (!m) return;
  m.textContent = text;
  m.style.color = color || "#ff8a80";
}

async function exchange(coins) {
  coins = Math.floor(Number(coins) || 0);
  if (!_isAuth) { setMsg("Сначала войдите в аккаунт"); return; }
  if (coins < 10) { setMsg("Минимум 10 ₡ за раз"); return; }

  setMsg("Обмениваем…", "#7fe1f4");
  try {
    const r = await fetch("/games-api/wallet/exchange", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken() },
      body: JSON.stringify({ coins }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error || "Не удалось обменять"); return; }
    // Обновляем баланс и перерисовываем секцию.
    await fetchWallet();
    const section = document.getElementById("wallet-section");
    if (section) {
      const wrap = document.createElement("div");
      wrap.innerHTML = renderSection();
      section.parentNode.replaceChild(wrap.firstElementChild, section);
      bindActions(document.getElementById("wallet-section"));
    }
    setMsg(`+${j.pearls.toLocaleString("ru-RU")} 🦪 зачислено!`, "#7fe1f4");
  } catch (e) {
    setMsg("Ошибка сети, попробуйте ещё раз");
  }
}

// --- Монтирование: следим за открытием Сокровищницы ---------------------
function mount() {
  const chestModal = document.getElementById("chest-modal");
  if (!chestModal) return;

  // Пробуем сразу — возможно, секции уже в DOM.
  // Если ещё нет — повторим при клике на кнопку 🎁 (chest-btn).
  const tryInject = async () => {
    await fetchAuth();
    if (_isAuth && !_walletLoaded) {
      await fetchWallet();
      _walletLoaded = true;
    }
    if (!injectSection()) {
      setTimeout(injectSection, 300);
    }
  };

  // Кнопка открытия Сокровищницы.
  const chestBtn = document.getElementById("chest-btn");
  if (chestBtn) chestBtn.addEventListener("click", tryInject);

  // На случай, если модалка открывается программно — ловим класс visible.
  const observer = new MutationObserver(() => {
    if (chestModal.classList.contains("visible")) tryInject();
  });
  observer.observe(chestModal, { attributes: true, attributeFilter: ["class"] });

  // Первичная попытка (если модалка уже открыта при загрузке).
  if (chestModal.classList.contains("visible")) tryInject();
}
