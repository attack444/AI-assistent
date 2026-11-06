// =============================================================================
//  Витрина демо-сайтов: лёгкая аналитика переходов.
//
//  События:
//    visit_demo   — открытие демо-сайта (пиксель на utro.neobrain.site);
//    click_demo   — клик «Открыть демо» на витрине /neobrain/examples;
//    click_create — клик «Сделать такой же» → /neobrain/ide;
//    click_offer  — устарел (SEO-оффер удалён вместе с /neobrain/uslugi),
//                  оставлен в KNOWN_EVENTS для совместимости со старыми пикселями.
//
//  Хранилище — JSON в /app/data (named volume neobrain_llm_settings,
//  переживает пересборку контейнера). Трекинг через GET-пиксель 1x1:
//  CSRF-токен и CORS-preflight для него не нужны, анонимному <img> всё равно.
//  Событие/источник едут в query, ответ — прозрачный GIF (не json), чтобы
//  не читать тело и не провоцировать ошибок на странице-источнике.
// =============================================================================
const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.DATA_DIR || "/app/data";
const FILE = path.join(DATA_DIR, "showcase-analytics.json");

const KNOWN_EVENTS = new Set(["visit_demo", "click_demo", "click_create", "click_offer"]);

// Прозрачный GIF 1x1.
const GIF_PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return { counters: {}, bySource: {}, byDay: {}, firstSeen: null };
  }
}

function save(data) {
  data.updatedAt = new Date().toISOString();
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

function normalizeEvent(ev) {
  return typeof ev === "string" && KNOWN_EVENTS.has(ev) ? ev : "visit_demo";
}

// GET /api/track?event=...&source=... — инкремент счётчиков (пиксель 1x1).
function track(req, res) {
  const event = normalizeEvent(req.query.event);
  const source =
    (typeof req.query.source === "string" && req.query.source.trim().slice(0, 32)) ||
    "direct";
  const day = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD" (UTC)

  const data = load();
  data.counters[event] = (data.counters[event] || 0) + 1;
  if (!data.firstSeen) data.firstSeen = day;

  data.bySource[source] = data.bySource[source] || {};
  data.bySource[source][event] = (data.bySource[source][event] || 0) + 1;

  data.byDay[day] = data.byDay[day] || {};
  data.byDay[day][event] = (data.byDay[day][event] || 0) + 1;

  try {
    save(data);
  } catch (e) {
    console.error("[showcase] save error:", e.message);
  }

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "image/gif");
  res.send(GIF_PIXEL);
}

// GET /api/track/stats — текущие показатели (нужен вход).
function stats(_req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  res.json(load());
}

module.exports = { track, stats };
