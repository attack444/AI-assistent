#!/usr/bin/env node
// =============================================================================
//  Аудит billing ledger (CLI).
//
//  Логика — в services/web/src/billingAudit.js (её же запускает ежедневный
//  watchdog с VK-алертом). Скрипт нужен для ручного прогона:
//    node scripts/billing-audit.js [--json]
//  Exit code 1 — найдены расхождения.
// =============================================================================
const fs = require("fs");
const path = require("path");
// В контейнере web код лежит в /app/src, в репозитории — в services/web/src.
const srcDir = fs.existsSync(path.join(__dirname, "..", "src", "db.js"))
  ? path.join(__dirname, "..", "src")
  : path.join(__dirname, "..", "services", "web", "src");
const prisma = require(path.join(srcDir, "db"));
const { runAudit } = require(path.join(srcDir, "billingAudit"));

(async () => {
  const json = process.argv.includes("--json");
  const report = await runAudit();
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Задач проверено: ${report.tasks.checked}, расхождений: ${report.tasks.failures}`);
    console.log(`Пополнений проверено: ${report.topups.checked}, расхождений: ${report.topups.failures}`);
    console.log(`Пользователей с битым балансом: ${report.users.failures}`);
    for (const f of report.failures) console.log("  ✗", JSON.stringify(f));
    console.log(report.ok ? "ИТОГ: ledger сходится" : "ИТОГ: есть расхождения");
  }
  await prisma.$disconnect();
  process.exit(report.ok ? 0 : 1);
})().catch(async (e) => {
  console.error("billing-audit:", e.message);
  await prisma.$disconnect().catch(() => {});
  process.exit(2);
});
