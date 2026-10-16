// =============================================================================
//  ЖУРНАЛ КРИТИЧНЫХ ОПЕРАЦИЙ.
//
//  Отличие от utils/analytics (маркетинг):
//    - audit пишет в audit_events (технический журнал для расследования)
//    - analytics пишет в analytics_events (воронка, конверсии)
//
//  Примеры использования:
//    const audit = require("../utils/audit");
//    await audit.record(req, {
//      kind: "admin_action",
//      action: "game_created",
//      actorType: "user",
//      actorId: req.user.id,
//      details: { slug: "new-game", title: "..." },
//    });
//
//  Fire-and-forget: ошибка записи в audit НЕ должна ломать основную логику
//  (аудит — вспомогательный, не критичный путь).
// =============================================================================
const prisma = require("../db");

const VALID_KINDS = new Set([
  "migration_applied", // применилась миграция БД
  "admin_action",      // действие в админке (создал/удалил игру и т.п.)
  "security",          // логины, смены паролей, подозрительная активность
  "payment",           // платежи Robokassa
  "system",            // системные события (бэкапы, безопасность)
]);

// Записать событие. req опционален — для системных событий (миграция, бэкап)
// можно вызвать без него.
async function record(req, { kind, action, actorType, actorId, details, result } = {}) {
  try {
    if (!kind || !action) {
      console.warn("[audit] record: нужны kind и action");
      return null;
    }
    if (!VALID_KINDS.has(kind)) {
      console.warn("[audit] record: неизвестный kind:", kind);
    }
    const row = await prisma.auditEvent.create({
      data: {
        kind: String(kind).slice(0, 60),
        action: String(action).slice(0, 120),
        actorType: actorType || (req && req.user ? "user" : req && req.gameUser ? "game_user" : null),
        actorId: actorId || (req && req.user ? req.user.id : req && req.gameUser ? req.gameUser.id : null),
        details: details || null,
        ip: req ? (req.ip || "").slice(0, 60) : null,
        userAgent: req ? String(req.headers?.["user-agent"] || "").slice(0, 250) : null,
        result: result || "success",
      },
    });
    return row;
  } catch (e) {
    // Не бросаем дальше — аудит не должен ломать основной flow.
    console.error("[audit] record failed:", e.message);
    return null;
  }
}

// Синхронная «запись без ожидания» — для fire-and-forget.
function recordAsync(req, payload) {
  record(req, payload).catch(() => {});
}

module.exports = { record, recordAsync, VALID_KINDS };
