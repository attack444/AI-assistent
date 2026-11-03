#!/usr/bin/env node
// =============================================================================
//  Аудит billing ledger.
//
//  Проверяет два инварианта:
//   1) по каждой задаче: hold = release + debit (для завершённых);
//   2) по каждому успешному balance_topup есть ровно одна topup-запись
//      с ключом topup:payment:<paymentId> и той же суммой.
//
//  Запуск (внутри web-контейнера или локально с DATABASE_URL):
//    node scripts/billing-audit.js [--json]
//  Exit code 1 — найдены расхождения (можно ставить в cron/алерт).
// =============================================================================
const fs = require("fs");
const path = require("path");
// В контейнере web код лежит в /app/src, в репозитории — в services/web/src.
const srcDir = fs.existsSync(path.join(__dirname, "..", "src", "db.js"))
  ? path.join(__dirname, "..", "src")
  : path.join(__dirname, "..", "services", "web", "src");
const prisma = require(path.join(srcDir, "db"));
const { auditTaskBalance } = require(path.join(srcDir, "billingLedger"));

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
    if (!r.ok) {
      failures.push({
        taskId: t.id,
        status: t.status,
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
    select: { id: true, amountRub: true, createdAt: true },
  });
  const entries = await prisma.billingEntry.findMany({
    where: { kind: "topup" },
    select: { idempotencyKey: true, amountRub: true },
  });
  const byKey = new Map(entries.map((e) => [e.idempotencyKey, Number(e.amountRub)]));
  const failures = [];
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
  return { checked: payments.length, failures };
}

(async () => {
  const json = process.argv.includes("--json");
  const [tasks, topups] = await Promise.all([auditTasks(), auditTopups()]);
  const failures = [...tasks.failures, ...topups.failures];
  const report = {
    ok: failures.length === 0,
    tasks: { checked: tasks.checked, failures: tasks.failures.length },
    topups: { checked: topups.checked, failures: topups.failures.length },
    failures,
  };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Задач проверено: ${tasks.checked}, расхождений: ${tasks.failures.length}`);
    console.log(`Пополнений проверено: ${topups.checked}, расхождений: ${topups.failures.length}`);
    for (const f of failures) console.log("  ✗", JSON.stringify(f));
    console.log(failures.length ? "ИТОГ: есть расхождения" : "ИТОГ: ledger сходится");
  }
  await prisma.$disconnect();
  process.exit(failures.length ? 1 : 0);
})().catch(async (e) => {
  console.error("billing-audit:", e.message);
  await prisma.$disconnect().catch(() => {});
  process.exit(2);
});
