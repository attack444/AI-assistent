// =============================================================================
//  Своя событийная аналитика (без внешних сервисов).
//
//  recordEvent(req, res, name, props) — пишет строку в analytics_events «в фоне»
//  (не ждём БД, не ломаем запрос). userId берётся из req.user (или из
//  props.userId для webhook'ов без сессии), sessionId — анонимная кука nb_uid,
//  site — по Host (neobrain|games), path/referrer — из запроса. props —
//  произвольный JSON (санитизируется и ограничивается по размеру).
// =============================================================================
const crypto = require("crypto");
const prisma = require("../db");
const config = require("../config");

const UID_COOKIE = "nb_uid";

// По какому сайту идёт запрос: 5mb2.* → "games", иначе "neobrain".
// Дублирует isGamesHost из app.js (вынесено сюда, чтобы не тянуть app.js).
function siteFor(req) {
  const host = (req.hostname || "").toLowerCase();
  return (config.hostsGames || []).some((h) => host === h || host.endsWith("." + h))
    ? "games"
    : "neobrain";
}

// Анонимный id браузера: берём из куки, при отсутствии ставим новую.
// Это НЕ персональные данные — случайная hex-строка, нужна только чтобы
// группировать события одной сессии/посетителя в агрегатах.
function ensureSessionId(req, res) {
  let sid = req.cookies && req.cookies[UID_COOKIE];
  if (!sid) {
    sid = crypto.randomBytes(16).toString("hex");
    res.cookie(UID_COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 365 * 24 * 60 * 60 * 1000, // год
    });
  }
  return sid;
}

// Оставляем в props только JSON-безопасные значения и режем размер.
// userId выкидываем из props — он уже лежит в отдельной колонке.
function sanitizeProps(props) {
  if (!props || typeof props !== "object") return null;
  let clean;
  try {
    clean = JSON.parse(JSON.stringify(props));
  } catch (_) {
    return null;
  }
  if (clean && typeof clean === "object") delete clean.userId;
  if (JSON.stringify(clean).length > 4000) return { truncated: true };
  return clean;
}

function recordEvent(req, res, name, props = {}) {
  try {
    const data = {
      name: String(name).slice(0, 64),
      site: siteFor(req),
      userId: (props && props.userId) || (req.user ? req.user.id : null),
      sessionId: ensureSessionId(req, res),
      path: ((req.originalUrl || req.path || "").split("?")[0]).slice(0, 500) || null,
      referrer: (req.get("referer") || "").slice(0, 500) || null,
      props: sanitizeProps(props),
    };
    // Fire-and-forget: событие не должно тормозить или ронять запрос.
    prisma.analyticsEvent.create({ data }).catch((e) => {
      console.error("[analytics] save:", e.message);
    });
  } catch (e) {
    console.error("[analytics] record:", e.message);
  }
}

module.exports = { recordEvent, siteFor, UID_COOKIE };
