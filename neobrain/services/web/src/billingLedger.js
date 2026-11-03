// =============================================================================
//  Billing ledger — append-only журнал денежных движений.
//
//  balanceRub/reservedRub остаются источником истины: их меняют атомарные
//  SQL/транзакции. Ledger пишется рядом (best-effort) и даёт:
//    - аудит каждого hold/debit/release/refund/topup;
//    - UNIQUE idempotencyKey от двойной записи;
//    - сверку с Robokassa и историю для поддержки.
//
//  Для платежей используется строгая запись внутри транзакции (entryData),
//  для агентских hold/debit/release — best-effort: сбой аудита не должен
//  блокировать выполнение задачи или возврат средств.
// =============================================================================
const crypto = require("crypto");
const prisma = require("./db");

function round4(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
}

function entryData({ userId, taskId = null, kind, amountRub, idempotencyKey, meta = null }) {
  return {
    userId,
    taskId: taskId || null,
    kind,
    amountRub: round4(amountRub),
    idempotencyKey,
    meta: meta || null,
  };
}

async function record(payload, client = prisma) {
  if (!payload || !payload.userId || !payload.kind || !payload.idempotencyKey) return null;
  const amount = round4(payload.amountRub);
  if (!(amount > 0)) return null;
  try {
    return await client.billingEntry.create({ data: entryData({ ...payload, amountRub: amount }) });
  } catch (err) {
    // P2002 — это и есть идемпотентность: движение уже записано.
    if (err && err.code === "P2002") return null;
    console.error("[billing] ledger:", err.message);
    return null;
  }
}

async function recordHold({ userId, taskId, amountRub, meta = null }) {
  return record({
    userId, taskId, kind: "hold", amountRub,
    idempotencyKey: `hold:${taskId || userId}:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`,
    meta,
  });
}

async function recordRelease({ userId, taskId, amountRub, meta = null }) {
  return record({
    userId, taskId, kind: "release", amountRub,
    idempotencyKey: `release:${taskId || userId}:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`,
    meta,
  });
}

async function recordDebit({ userId, taskId, amountRub, tokenLogId, meta = null }) {
  return record({
    userId, taskId, kind: "debit", amountRub,
    idempotencyKey: tokenLogId
      ? `debit:token:${tokenLogId}`
      : `debit:${taskId || userId}:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`,
    meta,
  });
}

async function recordRefund({ userId, taskId, amountRub, reason, meta = null }) {
  return record({
    userId, taskId, kind: "refund", amountRub,
    idempotencyKey: `refund:${taskId || userId}:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`,
    meta: { reason: reason || null, ...(meta || {}) },
  });
}

// Для topup вызывается внутри транзакции платежа: paymentId — естественный
// идемпотентный ключ (один платёж = одна запись).
function topupData({ userId, paymentId, amountRub, meta = null }) {
  return entryData({
    userId,
    taskId: null,
    kind: "topup",
    amountRub,
    idempotencyKey: `topup:payment:${paymentId}`,
    meta,
  });
}

async function listUserEntries(userId, { limit = 100 } = {}) {
  if (!userId) return [];
  return prisma.billingEntry.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(Number(limit) || 100, 1), 200),
  });
}

// Инвариант задачи: hold = release + debit (refund — отдельное движение
// баланса, в резерв не возвращается). Для running допускается остаток hold.
// Используется scripts/billing-audit.js; чистая функция — для тестов.
function auditTaskBalance({ status, entries = [] } = {}) {
  const sums = { hold: 0, debit: 0, release: 0, refund: 0 };
  for (const e of entries) {
    if (e && Object.prototype.hasOwnProperty.call(sums, e.kind)) {
      sums[e.kind] += Number(e.amountRub || 0);
    }
  }
  const net = round4(sums.hold - sums.release - sums.debit);
  const terminal = ["completed", "failed", "cancelled"].includes(status);
  const ok = terminal ? Math.abs(net) <= 0.0001 : net >= -0.0001;
  return { sums, net, terminal, ok };
}

module.exports = {
  record,
  entryData,
  topupData,
  recordHold,
  recordRelease,
  recordDebit,
  recordRefund,
  listUserEntries,
  auditTaskBalance,
};
