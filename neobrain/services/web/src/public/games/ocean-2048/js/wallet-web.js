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

// Обновляет бейдж «Кредиты» в шапке игры. Показываем только если игрок
// залогинен и баланс > 0. Иначе — скрыт (шапка не засоряется).
function updateCreditsBadge() {
  const statEl = document.getElementById("credits-stat");
  const valEl = document.getElementById("credits-balance");
  if (!statEl || !valEl) return;
  const balance = _wallet ? Number(_wallet.balance) || 0 : 0;
  if (_isAuth && balance > 0) {
    valEl.textContent = balance.toLocaleString("ru-RU") + " ₡";
    statEl.hidden = false;
  } else {
    statEl.hidden = true;
  }
}

async function fetchWallet() {
  try {
    const r = await fetch("/games-api/me/wallet", { credentials: "same-origin" });
    if (!r.ok) { _wallet = null; return; }
    _wallet = await r.json();
  } catch { _wallet = null; }
  updateCreditsBadge();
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
       <button type="button" class="btn btn-ghost" style="display:block;width:100%" data-wallet-action="open-topup">
         💰 Пополнить кредиты
       </button>`
    : `<a href="/games/login" class="btn btn-primary" style="display:block;width:100%;text-align:center;text-decoration:none">
         Войти и пополнить
       </a>`;

  return `
    <div class="chest-section" id="wallet-section" data-chest-tab="credits" data-chest-tab-hidden>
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
      if (act === "open-topup") return showTopupModal();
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
    // Toast + авторелоад через 1.8 сек, чтобы main.js подтянул жемчуг
    // через ci() → getVkGrants → clearVkGrants. Жемчуг применится к счёту.
    showToast(`+${j.pearls.toLocaleString("ru-RU")} 🦪 зачислено!`, { color: "#7fe1f4", duration: 1800 });
    setMsg(`Обменяно ${j.exchanged} ₡ → ${j.pearls.toLocaleString("ru-RU")} 🦪. Перезагружаем игру…`, "#7fe1f4");
    setTimeout(() => location.reload(), 1800);
  } catch (e) {
    setMsg("Ошибка сети, попробуйте ещё раз");
  }
}

// --- Toast: всплывающее уведомление по центру экрана ----------------------
function showToast(text, opts) {
  const duration = (opts && opts.duration) || 3000;
  const color = (opts && opts.color) || "#ffd700";
  const el = document.createElement("div");
  el.style.cssText = `
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    z-index: 99999; background: rgba(10,30,50,.95);
    border: 2px solid ${color}; border-radius: 14px;
    padding: 16px 24px; color: #fff; font-size: 1.1rem;
    font-weight: 700; text-align: center; font-family: inherit;
    box-shadow: 0 12px 40px rgba(0,0,0,.7);
    pointer-events: none; opacity: 0;
    transition: opacity .25s ease;
  `;
  el.textContent = text;
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = "1"; });
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 300);
  }, duration);
}

// --- Монтирование: следим за открытием Сокровищницы ---------------------
function mount() {
  // Обновляем бейдж кредитов в шапке при старте (не ждём открытия Сокровищницы).
  fetchAuth().then(() => {
    if (_isAuth) return fetchWallet();
    updateCreditsBadge();
  }).catch(() => { /* тихо */ });

  const chestModal = document.getElementById("chest-modal");
  if (!chestModal) return;

  // Пробуем сразу — возможно, секции уже в DOM.
  // Если ещё нет — повторим при клике на кнопку 🎁 (chest-btn).
  const tryInject = async () => {
    await fetchAuth();
    // Всегда подтягиваем свежий баланс — он мог измениться после пополнения
    // через Robokassa или после обмена на другом устройстве.
    if (_isAuth) await fetchWallet();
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

// --- Модалка пополнения кредитов -----------------------------------------
// Отдельный оверлей поверх Сокровищницы. Показывает 4 пакета с бонусами
// и поле свободной суммы. При выборе — создаём чек Robokassa и редиректим.
function showTopupModal() {
  if (!_isAuth) { setMsg("Сначала войдите в аккаунт"); return; }
  // Защита от двойного открытия.
  if (document.getElementById("wallet-topup-overlay")) return;

  const packs = (_wallet && _wallet.packs) || [];
  const overlay = document.createElement("div");
  overlay.id = "wallet-topup-overlay";
  overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 10000;
    background: rgba(0,0,0,.8); backdrop-filter: blur(6px);
    display: flex; align-items: center; justify-content: center;
    padding: 20px; overflow-y: auto;
  `;

  const packCards = packs.map((p) => `
    <button type="button" class="wallet-pack-card" data-pack-id="${p.id}"
            style="padding:14px;border-radius:12px;border:1px solid rgba(255,215,0,.35);
                   background:linear-gradient(135deg,rgba(255,215,0,.10),rgba(0,0,0,.3));
                   color:inherit;cursor:pointer;text-align:left;font-family:inherit;
                   transition:transform .12s,border-color .12s">
      <div style="font-weight:700;color:#ffd700;font-size:1.15rem">
        ${p.coins.toLocaleString("ru-RU")} ₡
      </div>
      ${p.bonus > 0 ? `<div style="font-size:.78rem;color:#7fe1f4">+${p.bonus}% бонус</div>` : `<div style="font-size:.78rem;opacity:.5">&nbsp;</div>`}
      <div style="margin-top:6px;font-size:.95rem">${p.priceRub.toLocaleString("ru-RU")} ₽</div>
    </button>
  `).join("");

  overlay.innerHTML = `
    <div style="background:linear-gradient(180deg,#1a3a52,#0c2138);
                border:2px solid #ffd700;border-radius:18px;
                max-width:520px;width:100%;padding:24px 22px;
                color:#f5f5f5;font-family:inherit;
                box-shadow:0 20px 50px rgba(0,0,0,.7);max-height:90vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <div style="color:#ffd700;font-size:1.2rem;font-weight:700">💳 Пополнение кредитов</div>
        <button type="button" id="wallet-topup-close"
                style="background:transparent;border:none;color:#b8d4e8;font-size:1.5rem;cursor:pointer;padding:4px 8px;line-height:1">✕</button>
      </div>

      <p style="font-size:.85rem;color:#b8d4e8;margin:0 0 14px;line-height:1.5">
        Кредиты ₡ — внутренние баллы. Не подлежат возврату в рублях.
        <a href="/games/credits" target="_blank" style="color:#7fe1f4">Правила</a>.
      </p>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px">
        ${packCards}
      </div>

      <div style="border-top:1px solid rgba(255,255,255,.12);padding-top:14px;margin-top:8px">
        <div style="font-weight:600;font-size:.95rem;margin-bottom:8px">Своя сумма (от 50 ₽)</div>
        <div style="display:flex;gap:8px">
          <input type="number" id="wallet-topup-custom" min="50" max="100000" step="1"
                 placeholder="777"
                 style="flex:1;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.25);
                        background:rgba(0,0,0,.35);color:#fff;font:inherit;font-size:1rem;box-sizing:border-box">
          <button type="button" id="wallet-topup-custom-go"
                  style="padding:10px 18px;border-radius:10px;border:none;
                         background:linear-gradient(135deg,#ffd700,#00b8d4);color:#04222e;
                         font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap">
            Оплатить
          </button>
        </div>
      </div>

      <p id="wallet-topup-msg" style="min-height:1.4em;margin:12px 0 0;font-size:.85rem;color:#ff8a80"></p>
    </div>
  `;

  document.body.appendChild(overlay);

  // Закрытие.
  const close = () => overlay.remove();
  overlay.querySelector("#wallet-topup-close").addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", function esc(e) {
    if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); }
  });

  // Клики по пакетам.
  overlay.querySelectorAll(".wallet-pack-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      createWalletCheckout({ packId: btn.dataset.packId }, overlay);
    });
    btn.addEventListener("mouseenter", () => { btn.style.transform = "translateY(-2px)"; });
    btn.addEventListener("mouseleave", () => { btn.style.transform = ""; });
  });

  // Свободная сумма.
  const customInput = overlay.querySelector("#wallet-topup-custom");
  const customGo = overlay.querySelector("#wallet-topup-custom-go");
  const setTopupMsg = (text) => {
    const m = overlay.querySelector("#wallet-topup-msg");
    if (m) m.textContent = text;
  };
  customGo.addEventListener("click", () => {
    const v = Math.floor(Number(customInput.value));
    if (!Number.isFinite(v) || v < 50 || v > 100000) {
      setTopupMsg("Сумма должна быть от 50 до 100 000 ₽"); return;
    }
    createWalletCheckout({ customAmount: v }, overlay);
  });
  customInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); customGo.click(); }
  });
}

async function createWalletCheckout(body, overlay) {
  const m = overlay && overlay.querySelector("#wallet-topup-msg");
  if (m) { m.textContent = "Создаём заказ…"; m.style.color = "#7fe1f4"; }
  try {
    const r = await fetch("/games-api/wallet/checkout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken() },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.paymentUrl) {
      if (m) { m.textContent = j.error || "Не удалось создать заказ"; m.style.color = "#ff8a80"; }
      return;
    }
    // Уходим на Robokassa. После оплаты игрок вернётся на
    // /games/payment/success, где сможет запустить игру заново.
    location.href = j.paymentUrl;
  } catch (e) {
    if (m) { m.textContent = "Ошибка сети, попробуйте ещё раз"; m.style.color = "#ff8a80"; }
  }
}
