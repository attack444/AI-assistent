// =============================================================================
//  Web-фоллбэк лидерборда + связка с аккаунтом игрока 5mb2.
//
//  Анонимный режим (по умолчанию): playerKey = uuid из localStorage.
//  Залогиненный режим: playerKey = "gameUser:<id>" — рекорды идут в аккаунт.
//
//  При первом сабмите после логина один раз вызываем /games-api/auth/adopt-anonymous
//  с анонимным uuid — старые партии переезжают в аккаунт.
// =============================================================================
import sdk from "./platform-sdk-v2.js";

const GAME_SLUG = "ocean-2048";
const PK_KEY    = "ocean2048_pk";
const NAME_KEY  = "ocean2048_name";

// Кэш сессии: { gameUser: {id, displayName, ...} | null }. Заполняется один
// раз при загрузке страницы игры (см. resolveSession ниже).
let session = { gameUser: null, resolved: false };
let adoptPromise = null; // single-flight для adopt-anonymous

let namePromptOpen = false;
const pendingSubmits = [];

function readCookie(name) {
  try {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)" ));
    return m ? decodeURIComponent(m[1]) : "";
  } catch { return ""; }
}

async function csrfToken() {
  let t = readCookie("csrf");
  if (t) return t;
  try { await fetch("/api/games/leaderboard/" + GAME_SLUG, { credentials: "same-origin" }); } catch {}
  return readCookie("csrf");
}

// Анонимный идентификатор игрока (создаётся при первом заходе).
function anonymousKey() {
  let k = null;
  try { k = localStorage.getItem(PK_KEY); } catch {}
  if (!k) {
    k = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : ("web-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
    try { localStorage.setItem(PK_KEY, k); } catch {}
  }
  return k;
}

// Эффективный playerKey: gameUser:<id> для залогиненного, uuid для анонима.
function effectivePlayerKey() {
  if (session.gameUser) return "gameUser:" + session.gameUser.id;
  return anonymousKey();
}

// Имя для таблицы рекордов: displayName аккаунта > сохранённое в localStorage > Гость.
function playerName() {
  if (session.gameUser && session.gameUser.displayName) return session.gameUser.displayName;
  try { return localStorage.getItem(NAME_KEY) || "Гость"; } catch { return "Гость"; }
}

// --- Определение сессии игрока --------------------------------------------
// Один раз при загрузке спрашиваем /games-api/auth/me. Не бросаем и не падаем,
// если игрок не залогинен (обычный случай) — просто остаёмся анонимными.
async function resolveSession() {
  if (session.resolved) return session;
  session.resolved = true;
  try {
    const r = await fetch("/games-api/auth/me", { credentials: "same-origin" });
    if (r.ok) {
      const j = await r.json();
      if (j && j.user) session.gameUser = j.user;
    }
  } catch {}
  return session;
}

// --- Перенос анонимных рекордов в аккаунт (один раз) -----------------------
function adoptFlagKey() {
  return session.gameUser ? "ocean2048_adopted_" + session.gameUser.id : null;
}

async function adoptAnonymousOnce() {
  if (adoptPromise) return adoptPromise;
  if (!session.gameUser) return Promise.resolve();
  const flagKey = adoptFlagKey();
  try { if (localStorage.getItem(flagKey)) return Promise.resolve(); } catch {}
  adoptPromise = (async () => {
    try {
      const token = await csrfToken();
      const r = await fetch("/games-api/auth/adopt-anonymous", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
        body: JSON.stringify({ anonymousKey: anonymousKey() }),
      });
      if (r.ok) {
        try { localStorage.setItem(flagKey, "1"); } catch {}
      }
    } catch (e) {
      console.warn("[leaderboard-web] adopt failed:", e && e.message);
    }
  })();
  return adoptPromise;
}

// --- Попап ввода имени (для анонимных игроков) -----------------------------
function showNamePrompt() {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;z-index:9500;padding:16px;backdrop-filter:blur(4px);";
    overlay.innerHTML = `
      <div style="background:linear-gradient(180deg,#1a3a52,#0c2138);border:2px solid #ffd700;border-radius:18px;padding:24px 22px;max-width:380px;width:100%;text-align:center;color:#f5f5f5;font-family:inherit;box-shadow:0 20px 50px rgba(0,0,0,.7);">
        <div style="font-size:2.5rem;margin-bottom:8px;line-height:1;">🏆</div>
        <div style="color:#ffd700;font-size:1.15rem;font-weight:700;margin-bottom:6px;">Ты попал в топ!</div>
        <div style="color:#b8d4e8;font-size:.92rem;margin-bottom:16px;line-height:1.4;">Как тебя записать в таблице лидеров?</div>
        <input id="lb-name-input" type="text" maxlength="24" placeholder="Твоё имя" autocomplete="off" style="width:100%;padding:11px 14px;border-radius:10px;border:2px solid #ffd700;background:rgba(0,0,0,.4);color:#fff;font-size:1rem;font-family:inherit;box-sizing:border-box;outline:none;margin-bottom:14px;">
        <button id="lb-name-save" style="display:block;width:100%;padding:11px;border-radius:10px;border:none;background:linear-gradient(135deg,#ffd700,#00b8d4);color:#fff;font-weight:700;font-size:.95rem;cursor:pointer;text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px;font-family:inherit;">Сохранить</button>
        <button id="lb-name-skip" style="display:block;width:100%;padding:9px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:transparent;color:#b8d4e8;font-weight:600;font-size:.85rem;cursor:pointer;font-family:inherit;">Играть как Гость</button>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = overlay.querySelector("#lb-name-input");
    setTimeout(() => { try { input.focus(); } catch {} }, 100);

    const finish = (name) => {
      overlay.remove();
      const finalName = name || "Гость";
      try { localStorage.setItem(NAME_KEY, finalName); } catch {}
      resolve(!!name);
    };

    overlay.querySelector("#lb-name-save").addEventListener("click", () => {
      const v = String(input.value || "").trim().slice(0, 24);
      finish(v || "Гость");
    });
    overlay.querySelector("#lb-name-skip").addEventListener("click", () => finish(null));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const v = String(input.value || "").trim().slice(0, 24);
        finish(v || "Гость");
      }
    });
  });
}

// --- Реальный POST на наш бэкенд ------------------------------------------
async function doSubmit(score, level) {
  try {
    const token = await csrfToken();
    const res = await fetch(`/api/games/leaderboard/${GAME_SLUG}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify({
        gameSlug: GAME_SLUG,
        playerKey: effectivePlayerKey(),
        playerName: playerName(),
        score: Math.round(Number(score) || 0),
        level: Math.max(0, Number(level) | 0),
      }),
    });
    return res.ok;
  } catch (e) {
    console.warn("[leaderboard-web] submit failed:", e && e.message);
    return false;
  }
}

async function flushPending() {
  const queue = pendingSubmits.splice(0);
  for (const item of queue) {
    await doSubmit(item.score, item.level);
  }
}

// --- submitScore: натив → web-фоллбэк -------------------------------------
const _submitScore = sdk.submitScore.bind(sdk);
sdk.submitScore = async function (score, level) {
  let native = false;
  try { native = await _submitScore(score, level); } catch {}
  if (native) return true;

  await resolveSession();

  // Залогинен — перед первым сабмитом переносим анонимные рекорды в аккаунт.
  if (session.gameUser) {
    await adoptAnonymousOnce();
    return await doSubmit(score, level);
  }

  // Анонимный: если попап уже открыт — копим сабмиты.
  if (namePromptOpen) {
    pendingSubmits.push({ score, level });
    return true;
  }

  // Первый сабмит без имени — показываем попап.
  let storedName = null;
  try { storedName = localStorage.getItem(NAME_KEY); } catch {}
  if (!storedName) {
    pendingSubmits.push({ score, level });
    namePromptOpen = true;
    await showNamePrompt();
    namePromptOpen = false;
    await flushPending();
    return true;
  }

  return await doSubmit(score, level);
};

// --- getLeaderboard: натив → если пусто, читаем наш топ -------------------
const _getLeaderboard = sdk.getLeaderboard.bind(sdk);
sdk.getLeaderboard = async function () {
  try {
    const native = await _getLeaderboard();
    if (Array.isArray(native) && native.length) return native;
  } catch {}

  await resolveSession();

  try {
    const qs = new URLSearchParams({ limit: "10", playerKey: effectivePlayerKey() });
    const res = await fetch(`/api/games/leaderboard/${GAME_SLUG}?${qs}`, { credentials: "same-origin" });
    if (!res.ok) return [];
    const j = await res.json();
    return (j.entries || []).map((e) => ({ name: e.playerName, score: e.score, isMe: !!e.isYou }));
  } catch {
    return [];
  }
};

// --- isPlatform: включаем web, чтобы main.js дёрнул getLeaderboard/submitScore
const _isPlatform = sdk.isPlatform.bind(sdk);
sdk.isPlatform = function () {
  return _isPlatform() || this.host === "web";
};

// Предзагрузка сессии в фоне, чтобы первый сабмит был быстрым.
resolveSession();

export default sdk;
