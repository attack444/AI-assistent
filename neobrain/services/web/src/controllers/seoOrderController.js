// Заказы SEO-услуг: оплата с баланса, выполнение, возврат при ошибке.
const prisma = require("../db");
const seoPricing = require("../seoPricing");
const { addJob, getJobStatus } = require("../queue");
const seoSiteC = require("./seoSiteController");
const seoServices = require("../seoServices");
const optimizer = require("../seoSafeOptimizer");

async function create(req, res) {
  const service = String(req.body && req.body.service || "");
  const siteId = String(req.body && req.body.siteId || "");
  if (!seoServices.bySlug(service)) return res.status(400).json({ error: "Неизвестная услуга" });
  if (!["audit", "content", "optimization", "monitoring"].includes(service)) return res.status(400).json({ error: "Эта услуга пока оформляется через агента" });

  const site = await prisma.seoSite.findFirst({ where: { id: siteId, ownerId: req.user.id } });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  if (site.status !== "verified") return res.status(400).json({ error: "Сначала подтвердите владение сайтом" });
  if (service === "optimization" && !site.projectId) {
    return res.status(400).json({ error: "Оптимизация доступна для сайтов NeoBrain. Для внешнего сайта выберите аудит или контент." });
  }

  const opts = {
    topic: String(req.body.topic || "").trim().slice(0, 300),
    keywords: String(req.body.keywords || "").trim().slice(0, 500),
    tone: String(req.body.tone || "деловой").slice(0, 40),
    words: Math.max(500, Math.min(Number(req.body.words) || 900, 2000)),
    pages: Math.max(1, Math.min(Number(req.body.pages) || 1, 500)),
  };
  if (service === "content" && opts.topic.length < 3) return res.status(400).json({ error: "Опишите тему статьи" });

  let q;
  try { q = await seoPricing.quote(service, opts.pages, site.url); }
  catch (e) { return res.status(502).json({ error: "Не удалось рассчитать смету: " + e.message.slice(0, 120) }); }

  const price = q.priceRub;
  const paid = await prisma.user.updateMany({
    where: { id: req.user.id, balanceRub: { gte: price } },
    data: { balanceRub: { decrement: price } },
  });
  if (!paid.count) return res.status(402).json({ error: "Недостаточно баланса. Нужно " + price + " ₽, пополните счёт.", priceRub: price });

  const order = await prisma.seoOrder.create({
    data: {
      userId: req.user.id, siteId: site.id, service, amountRub: price,
      status: "paid", inputJson: JSON.stringify(opts),
    },
  });

  try {
    if (service === "content") {
      const content = await seoSiteC.generateContentForSite(site, opts);
      const done = await prisma.seoOrder.update({
        where: { id: order.id },
        data: { status: "done", resultJson: JSON.stringify({ content }) },
      });
      return res.status(201).json({ ok: true, order: done, content, priceRub: price });
    }
    if (service === "monitoring") {
      const base = site.monitoringUntil && site.monitoringUntil.getTime() > Date.now() ? site.monitoringUntil.getTime() : Date.now();
      const until = new Date(base + 30 * 86400000);
      await prisma.seoSite.update({ where: { id: site.id }, data: { monitoringUntil: until } });
      const done = await prisma.seoOrder.update({
        where: { id: order.id },
        data: { status: "done", resultJson: JSON.stringify({ monitoringUntil: until.toISOString() }) },
      });
      return res.status(201).json({ ok: true, order: done, monitoringUntil: until.toISOString(), priceRub: price });
    }
    if (service === "optimization") {
      const project = await prisma.project.findFirst({
        where: { id: site.projectId, ownerId: req.user.id },
        select: { id: true, name: true, slug: true, domain: true },
      });
      if (!project) throw new Error("Проект NeoBrain не найден");
      const result = await optimizer.apply(project);
      const done = await prisma.seoOrder.update({
        where: { id: order.id },
        data: { status: "done", resultJson: JSON.stringify({ optimization: result }) },
      });
      return res.status(201).json({ ok: true, order: done, optimization: result, priceRub: price });
    }
    const taskId = await addJob("seoAudit", { userId: req.user.id, projectId: null, urls: [site.url], orderId: order.id });
    const queued = await prisma.seoOrder.update({ where: { id: order.id }, data: { status: "queued", taskId: String(taskId) } });
    return res.status(201).json({ ok: true, order: queued, taskId: String(taskId), priceRub: price });
  } catch (e) {
    await prisma.user.update({ where: { id: req.user.id }, data: { balanceRub: { increment: price } } }).catch(() => {});
    await prisma.seoOrder.update({ where: { id: order.id }, data: { status: "refunded", error: String(e.message || e).slice(0, 500) } }).catch(() => {});
    return res.status(502).json({ error: "Услуга не выполнена, деньги возвращены: " + String(e.message || e).slice(0, 160), refunded: true });
  }
}

async function list(req, res) {
  const orders = await prisma.seoOrder.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, service: true, amountRub: true, status: true, createdAt: true, siteId: true, error: true },
  });
  res.json({ ok: true, orders });
}

async function get(req, res) {
  let order = await prisma.seoOrder.findFirst({ where: { id: req.params.id, userId: req.user.id } });
  if (!order) return res.status(404).json({ error: "Заказ не найден" });
  // Аудит выполняется в BullMQ: подтягиваем статус задачи и фиксируем результат.
  if (order.status === "queued" && order.taskId && order.service === "audit") {
    try {
      const st = await getJobStatus("seoAudit", order.taskId);
      if (st && (st.state === "completed" || st.state === "failed")) {
        order = await prisma.seoOrder.update({
          where: { id: order.id },
          data: st.state === "completed"
            ? { status: "done", resultJson: JSON.stringify({ audit: st.result || null }) }
            : { status: "error", error: "Аудит не выполнен" },
        });
      }
    } catch (e) { /* статус обновится позже */ }
  }
  res.json({ ok: true, order });
}

module.exports = { create, list, get };
