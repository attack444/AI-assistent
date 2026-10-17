// =============================================================================
//  Web-донаты для Ocean 2048 (5mb2.ru). Отдельно от VK-версии.
//
//  Как работает:
//   1) Игра инициализируется, host="web".
//   2) Мы подменяем host на "vk" — чтобы main.js думал, что работает в VK
//      и вызывал ci() / buyDonate() при старте/покупке.
//   3) Переопределяем три метода SDK:
//      - buyDonate(id)      → POST /games-api/payments/robokassa/create
//                             → редирект на auth.robokassa.ru
//      - getVkGrants()      → GET  /games-api/me/grants
//                             (возвращает {pearls: total}, ids копим)
//      - clearVkGrants()    → POST /games-api/me/grants/consume с этими ids
//   4) Синхронизируем цены донат-паков (в chest.js VK-цены 49/129/299/699,
//      а наш бэк выставляет 50/150/400/900 — иначе игрок увидит одну цифру,
//      а в чеке будет другая).
//
//  VK-версию это НЕ трогает: код подключается только когда host="web"
//  (проверка внутри каждой функции).
// =============================================================================
import sdk from "./platform-sdk-v2.js";
import { DONATE_PACKS } from "./chest.js";

// --- Синхронизация цен ---------------------------------------------------
// Наши цены (см. config.payments.gameDonatePacks). Обновляем в самих
// объектах паков — main.js держит тот же массив (ES modules шарят ссылку).
const WEB_PRICES = {
  donate_small:  50,
  donate_medium: 150,
  donate_large:  400,
  donate_mega:   900,
};
DONATE_PACKS.forEach((p) => {
  if (WEB_PRICES[p.id]) p.priceRub = WEB_PRICES[p.id];
});

// --- Утилиты -------------------------------------------------------------
function isWeb() {
  return sdk._realHost === "web" || sdk.host === "web";
}

function readCookie(name) {
  try {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  } catch { return ""; }
}

async function csrfToken() {
  let t = readCookie("csrf");
  if (t) return t;
  try { await fetch("/games-api/auth/me", { credentials: "same-origin" }); } catch {}
  return readCookie("csrf");
}

// Память "что забрали" — заполняется в getVkGrants, используется в clearVkGrants.
let _pendingGrantIds = [];

// --- Патчи SDK -----------------------------------------------------------

// 1. buyDonate — создать чек и уйти на Robokassa.
const _buyDonate = sdk.buyDonate.bind(sdk);
sdk.buyDonate = async function (id) {
  if (!isWeb()) return _buyDonate(id);
  if (!id) return { ok: false };
  try {
    const token = await csrfToken();
    const res = await fetch("/games-api/payments/robokassa/create", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ productType: String(id) }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.paymentUrl) {
      return { ok: false, error: j.error || "Не удалось создать заказ" };
    }
    // Уходим на Robokassa. После оплаты игрок вернётся на
    // /games/payment/success и запустит игру снова.
    location.href = j.paymentUrl;
    return { ok: true, itemId: String(id), pending: true };
  } catch (e) {
    console.warn("[donate-web] buyDonate failed:", e && e.message);
    return { ok: false };
  }
};

// 2. getVkGrants — забрать невыданный жемчуг из нашей БД.
const _getVkGrants = sdk.getVkGrants.bind(sdk);
sdk.getVkGrants = async function () {
  if (!isWeb()) return _getVkGrants();
  try {
    const res = await fetch("/games-api/me/grants", { credentials: "same-origin" });
    if (!res.ok) return { pearls: 0 };
    const j = await res.json();
    _pendingGrantIds = Array.isArray(j.grants) ? j.grants.map((g) => g.id) : [];
    return { pearls: Number(j.total) || 0 };
  } catch {
    return { pearls: 0 };
  }
};

// 3. clearVkGrants — подтвердить, что забрали (не начислить дважды).
const _clearVkGrants = sdk.clearVkGrants.bind(sdk);
sdk.clearVkGrants = async function () {
  if (!isWeb()) return _clearVkGrants();
  if (_pendingGrantIds.length === 0) return true;
  try {
    const token = await csrfToken();
    const res = await fetch("/games-api/me/grants/consume", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({ ids: _pendingGrantIds }),
    });
    _pendingGrantIds = [];
    return res.ok;
  } catch {
    return false;
  }
};

// 4. Подмена host: после init "web" → "vk".
//    Зачем: main.js в нескольких местах проверяет host==="vk" (ci(), донат-грид).
//    Наши методы выше уже дают правильный web-flow.
const _init = sdk.init.bind(sdk);
sdk.init = async function (...args) {
  const host = await _init(...args);
  sdk._realHost = host;
  if (host === "web") {
    // Только после init — до него host ещё не определён.
    sdk.host = "vk";
  }
  return host;
};

// --- Отправка партии на бэк (для истории и статистики в кабинете) -------
// Патчим submitScore: параллельно с отправкой рекорда (leaderboard) шлём
// POST /games-api/plays. Только если игрок залогинен (иначе бэк вернёт 401).
// Партия — событие завершения игры, не путаем с рекордом: рекорд — лучший
// счёт за всё время, партия — «сыграл только что».
const _submitScore2 = sdk.submitScore.bind(sdk);
sdk.submitScore = async function (score, level) {
  const result = await _submitScore2(score, level);

  // Отправляем партию в фоне, не блокируем ответ.
  if (isWeb()) {
    try {
      const me = await fetch("/games-api/auth/me", { credentials: "same-origin" });
      if (me.ok) {
        const token = await csrfToken();
        // gameSlug и mode: у нас одна игра, classic — по умолчанию.
        // TODO: main.js должен передавать mode сам — пока не трогаем
        // (не хватает информации, останется classic).
        await fetch("/games-api/plays", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
          body: JSON.stringify({
            gameSlug: "ocean-2048",
            score: Math.round(Number(score) || 0),
            level: Math.max(0, Number(level) | 0) || 1,
          }),
        }).catch(() => {});
      }
    } catch (e) { /* тихо */ }
  }

  return result;
};

export default sdk;
