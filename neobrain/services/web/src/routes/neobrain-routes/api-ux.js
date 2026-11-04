// =============================================================================
//  API: поиск по кабинету и уведомления (2026-10-27).
//  Поиск и колокольчик в топбаре раньше были декоративными: input[readonly]
//  без обработчика и кнопка без действия. Здесь — рабочий бэкенд.
// =============================================================================
const { express, prisma, requireAuth, ah } = require("./_shared");
const helpCenter = require("../../helpArticles");
const router = express.Router();

const STATIC_PAGES = [
  { title: "Обзор", url: "/neobrain/dashboard", keywords: "главная кабинет дашборд" },
  { title: "ИИ-агент", url: "/neobrain/ide", keywords: "чат ide редактор агент правки файлы" },
  { title: "Новая задача", url: "/neobrain/agent", keywords: "агент задача роль модель" },
  { title: "Проекты", url: "/neobrain/projects", keywords: "проекты рабочая папка файлы zip git" },
  { title: "SEO-аудит", url: "/neobrain/seo", keywords: "seo аудит проверка отчёт" },
  { title: "SEO-инструменты", url: "/neobrain/seo-tools", keywords: "seo инструменты бесплатно" },
  { title: "Отчёты", url: "/neobrain/reports", keywords: "pdf отчёты аудит" },
  { title: "Обучение", url: "/neobrain/learn", keywords: "курсы уроки learn" },
  { title: "Баланс", url: "/neobrain/balance", keywords: "оплата деньги баланс" },
  { title: "Настройки", url: "/neobrain/profile", keywords: "профиль пароль аккаунт" },
  { title: "Интеграции", url: "/neobrain/integrations", keywords: "github api ключи" },
  { title: "Помощь", url: "/neobrain/help", keywords: "справка faq поддержка статьи" },
];

const fmtDate = (d) => new Date(d).toLocaleDateString("ru-RU", { day: "2-digit", month: "short" });

// GET /api/search?q= — поиск по сайтам, отчётам, истории агента и разделам.
router.get("/search", requireAuth, ah(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (q.length < 2) return res.json({ ok: true, results: [] });
  const like = { contains: q, mode: "insensitive" };

  const [projects, reports, tasks] = await Promise.all([
    prisma.project.findMany({
      where: { ownerId: req.user.id, OR: [{ name: like }, { slug: like }, { domain: like }] },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, name: true, slug: true, domain: true, type: true, published: true },
    }),
    prisma.seoAuditReport.findMany({
      where: { userId: req.user.id, OR: [{ title: like }] },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, urlCount: true, createdAt: true },
    }),
    prisma.agentTask.findMany({
      where: { userId: req.user.id, instruction: like },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, instruction: true, createdAt: true },
    }),
  ]);

  const results = [];
  const lq = q.toLowerCase();
  STATIC_PAGES.filter((p) => (p.title + " " + p.keywords).toLowerCase().includes(lq)).slice(0, 5)
    .forEach((p) => results.push({ group: "Разделы", title: p.title, subtitle: "", url: p.url }));

  // Статьи справки — чтобы поиск в топбаре находил инструкции, а не только экраны.
  helpCenter.all()
    .filter((a) => (a.title + " " + a.summary + " " + a.category).toLowerCase().includes(lq))
    .slice(0, 4)
    .forEach((a) => results.push({ group: "Помощь", title: a.title, subtitle: a.summary.slice(0, 80), url: `/help/${a.slug}` }));

  projects.forEach((p) => results.push({
    group: "Проекты",
    title: p.name,
    subtitle: p.type === "dynamic" ? "dynamic" : "static",
    url: `/neobrain/ide?project=${encodeURIComponent(p.id)}`,
  }));

  reports.forEach((r) => results.push({
    group: "Отчёты",
    title: r.title,
    subtitle: `${r.urlCount} URL · ${fmtDate(r.createdAt)}`,
    url: `/neobrain/reports#report-${r.id}`,
  }));

  tasks.forEach((t) => results.push({
    group: "История агента",
    title: t.instruction.replace(/\s+/g, " ").slice(0, 90),
    subtitle: fmtDate(t.createdAt),
    url: `/neobrain/ide`,
  }));

  res.json({ ok: true, query: q, results: results.slice(0, 14) });
}));

// GET /api/notifications — последние события: деплои, платежи, задачи агента.
// Экспорт всех данных пользователя (152-ФЗ). Без пароля/сессий/секретов.
router.get("/profile/export", requireAuth, ah(async (req, res) => {
  const userId = req.user.id;
  const [user, subscription, projects, payments, tokens, tasks] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, role: true, createdAt: true, balanceRub: true },
    }),
    prisma.subscription.findUnique({ where: { userId } }),
    prisma.project.findMany({
      where: { ownerId: userId },
      select: { id: true, name: true, slug: true, domain: true, type: true, status: true, published: true, createdAt: true },
    }),
    prisma.payment.findMany({
      where: { subscription: { userId } },
      select: { id: true, productType: true, amountRub: true, status: true, createdAt: true },
      orderBy: { createdAt: "desc" }, take: 500,
    }),
    prisma.tokenLog.findMany({
      where: { userId },
      select: { taskType: true, model: true, promptTokens: true, outputTokens: true, costRub: true, createdAt: true },
      orderBy: { createdAt: "desc" }, take: 2000,
    }),
    prisma.agentTask.findMany({
      where: { userId },
      select: { instruction: true, model: true, costRub: true, createdAt: true },
      orderBy: { createdAt: "desc" }, take: 500,
    }),
  ]);
  if (!user) return res.status(404).json({ error: "пользователь не найден" });
  res.setHeader("Content-Disposition", `attachment; filename="neobrain-data-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exportedAt: new Date().toISOString(), user, subscription, projects, payments, tokenLogs: tokens, agentTasks: tasks });
}));

router.get("/notifications", requireAuth, ah(async (req, res) => {
  const [deploys, payments] = await Promise.all([
    prisma.deployLog.findMany({
      where: { project: { ownerId: req.user.id } },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { project: { select: { name: true, slug: true } } },
    }),
    prisma.payment.findMany({
      where: { subscription: { userId: req.user.id } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  const items = [];
  deploys.forEach((d) => items.push({
    type: d.status === "success" ? "deploy_ok" : "deploy_error",
    title: d.status === "success" ? `Проект «${d.project.name}» обновлён` : `Ошибка деплоя «${d.project.name}»`,
    text: d.status === "success" ? `Готово за ${Math.round((d.durationMs || 0) / 1000)} с` : (d.error || "Не удалось задеплоить"),
    url: "/neobrain/projects",
    createdAt: d.createdAt,
  }));
  payments.forEach((p) => items.push({
    type: "payment",
    title: p.status === "succeeded" ? `Платёж ${Number(p.amountRub)} ₽ прошёл` : `Платёж ${Number(p.amountRub)} ₽: ${p.status}`,
    text: p.productType || "оплата",
    url: "/neobrain/balance",
    createdAt: p.createdAt,
  }));

  // Окончание тарифа хостинга — отдельное уведомление.
  try {
    const sub = await prisma.subscription.findUnique({ where: { userId: req.user.id } });
    if (sub && sub.status === "active" && sub.expiresAt) {
      const days = Math.ceil((new Date(sub.expiresAt).getTime() - Date.now()) / 86400000);
      if (days <= 7) {
        items.push({
          type: "billing",
          title: days > 0 ? `Тариф хостинга истекает через ${days} дн.` : "Тариф хостинга истёк",
          text: "Продлите, чтобы сохранить лимиты и сайты",
          url: "/neobrain/plans",
          createdAt: new Date().toISOString(),
        });
      }
    }
  } catch (e) { /* ignore */ }

  items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ ok: true, items: items.slice(0, 12) });
}));

module.exports = router;
