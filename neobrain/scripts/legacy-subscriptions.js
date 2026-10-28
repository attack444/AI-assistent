// Проверка/миграция легаси-подписок (старые AI-планы Starter/Pro).
// Новые тарифы хостинга используют те же plan-коды, но в payment.productMeta
// есть hosting: true. Активные подписки без такого платежа — легаси.
//
// Запуск: node scripts/legacy-subscriptions.js [--apply]
// Без --apply только показывает; с --apply переводит в free/inactive.
const prisma = require("../services/web/src/db");

(async () => {
  const apply = process.argv.includes("--apply");
  const subs = await prisma.subscription.findMany({
    where: { plan: { in: ["starter", "pro"] }, status: "active" },
    include: { user: { select: { email: true } } },
  });
  const legacy = [];
  for (const s of subs) {
    const p = await prisma.payment.findFirst({
      where: {
        subscriptionId: s.id,
        status: "succeeded",
        productMeta: { path: ["hosting"], equals: true },
      },
      select: { id: true },
    });
    if (!p) legacy.push(s);
  }
  console.log(`Активных подписок: ${subs.length}; легаси без hosting-платежа: ${legacy.length}`);
  for (const s of legacy) console.log(`- ${s.user.email}: ${s.plan} до ${s.expiresAt ? s.expiresAt.toISOString() : "—"}`);
  if (apply && legacy.length) {
    for (const s of legacy) {
      await prisma.subscription.update({
        where: { id: s.id },
        data: { plan: "free", status: "inactive", expiresAt: null, autoRenew: false },
      });
    }
    console.log(`Переведено в free: ${legacy.length}`);
  } else if (legacy.length) {
    console.log("Запустите с --apply, чтобы перевести легаси в free.");
  }
  await prisma.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
