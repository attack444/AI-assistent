// =============================================================================
//  Billing audit / anti-fraud watchdog.
//
//  Не трогает платежи и баланс — только читает и сверяет:
//   1) по задачам hold = release + debit;
//   2) у каждого успешного balance_topup есть ровно одна topup-запись;
//   3) нет «битых» пользователей: отрицательный баланс/резерв или
//      reservedRub > balanceRub (следы гонки/ручной правки).
//
//  Раз в сутки результат уходит админу в VK; ошибки только логируются,
//  чтобы аудит никогда не ронял web.
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");
const { auditTaskBalance } = require("./billingLedger");
const { sendAdminAlert } = require("./vk");

async function auditTasks() {
  const tasks = await prisma.agentTask.findMany({
    where: { billingEntries: { some: {} } },
    select: {
      id: true,
      status: true,
      instruction: true,
      billingEntries: { select: { kind: true, amountRub: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const failures = [];
  for (const t of tasks) {
    const r = auditTaskBalance({ status: t.status, entries: t.billingEntries });
    const issues = [];
    if (r.sums.debit > r.sums.hold + 0.0001) issues.push("debit > hold");
    if (r.sums.release > r.sums.hold + 0.0001) issues.push("release > hold");
    if (!r.ok) issues.push(r.terminal ? "net != 0" : "отрицательный остаток hold");
    if (issues.length) {
      failures.push({
        taskId: t.id,
        status: t.status,
        issues,
        net: r.net,
        sums: r.sums,
        instruction: String(t.instruction || "").slice(0, 80),
      });
    }
  }
  return { checked: tasks.length, failures };
}

async function auditTopups() {
  const first = await prisma.billingEntry.findFirst({
    where: { kind: "topup" },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  if (!first) return { checked: 0, failures: [] };

  const payments = await prisma.payment.findMany({
    where: {
      productType: "balance_topup",
      status: "succeeded",
      createdAt: { gte: first.createdAt },
    },
    select: { id: true, amountRub: true },
  });
  const entries = await prisma.billingEntry.findMany({
    where: { kind: "topup" },
    select: { idempotencyKey: true, amountRub: true },
  });
  const byKey = new Map(entries.map((e) => [e.idempotencyKey, Number(e.amountRub)]));
  const failures = [];
  const paymentIds = new Set(payments.map((p) => String(p.id)));
  for (const p of payments) {
    const key = `topup:payment:${p.id}`;
    if (!byKey.has(key)) {
      failures.push({ paymentId: p.id, issue: "нет topup-записи", amountRub: Number(p.amountRub) });
      continue;
    }
    const ledgerAmount = byKey.get(key);
    if (Math.abs(ledgerAmount - Number(p.amountRub)) > 0.0001) {
      failures.push({
        paymentId: p.id,
        issue: "сумма не совпадает",
        paymentRub: Number(p.amountRub),
        ledgerRub: ledgerAmount,
      });
    }
  }
  // Обратная проверка: topup-запись без успешного платежа.
  for (const [key, amountRub] of byKey.entries()) {
    if (!key.startsWith("topup:payment:")) continue;
    const paymentId = key.slice("topup:payment:".length);
    if (!paymentIds.has(String(paymentId))) {
      failures.push({ ledgerKey: key, issue: "topup без успешного платежа", ledgerRub: amountRub });
    }
  }
  return { checked: payments.length, failures };
}

async function auditUsers() {
  const broken = await prisma.$queryRaw`
    SELECT "id", "email", "balanceRub", "reservedRub"
    FROM "users"
    WHERE "balanceRub" < 0
       OR "reservedRub" < 0
       OR "reservedRub" > "balanceRub"
    LIMIT 100
  `.catch(() => []);
  return {
    checked: broken.length,
    failures: (broken || []).map((u) => ({
      userId: u.id,
      email: u.email,
      issue: "битый баланс/резерв",
      balanceRub: Number(u.balanceRub),
      reservedRub: Number(u.reservedRub),
    })),
  };
}

async function runAudit() {
  const [tasks, topups, users] = await Promise.all([auditTasks(), auditTopups(), auditUsers()]);
  const failures = [...tasks.failures, ...topups.failures, ...users.failures];
  return {
    ok: failures.length === 0,
    checkedAt: new Date().toISOString(),
    tasks: { checked: tasks.checked, failures: tasks.failures.length },
    topups: { checked: topups.checked, failures: topups.failures.length },
    users: { checked: users.checked, failures: users.failures.length },
    failures,
  };
}

function formatMessage(report) {
  if (!report || report.ok) return "";
  const lines = [
    "⚠️ Billing ledger: найдены расхождения",
    `задачи: ${report.tasks.failures}, topup: ${report.topups.failures}, users: ${report.users.failures}`,
  ];
  for (const f of (report.failures || []).slice(0, 5)) {
    lines.push("• " + JSON.stringify(f).slice(0, 300));
  }
  return lines.join("\n");
}

async function runAuditAndAlert() {
  try {
    const report = await runAudit();
    if (report.ok) return report;
    const day = new Date().toISOString().slice(0, 10);
    const key = `billing:audit:alert:${day}`;
    const first = await redis.set(key, "1", "EX", 2 * 86400, "NX").catch(() => "OK");
    if (first === null) return report; // уже алертили сегодня
    const sent = await sendAdminAlert(formatMessage(report)).catch(() => ({ ok: false }));
    console.warn("[billing-audit] расхождения:", JSON.stringify(report).slice(0, 1000), "alert:", sent.ok);
    return report;
  } catch (err) {
    console.error("[billing-audit]:", err.message);
    return null;
  }
}

function startBillingAudit(intervalMs = 24 * 60 * 60 * 1000) {
  const timer = setInterval(() => {
    runAuditAndAlert().catch((e) => console.error("[billing-audit] планировщик:", e.message));
  }, intervalMs);
  timer.unref();
  const first = setTimeout(() => {
    runAuditAndAlert().catch((e) => console.error("[billing-audit] первый запуск:", e.message));
  }, 5 * 60 * 1000);
  first.unref();
  console.log(`[billing-audit] планировщик запущен (интервал ${Math.round(intervalMs / 3600000)} ч)`);
  return timer;
}

module.exports = { auditTasks, auditTopups, auditUsers, runAudit, formatMessage, runAuditAndAlert, startBillingAudit };
