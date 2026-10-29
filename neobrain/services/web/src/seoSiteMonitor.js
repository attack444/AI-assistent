// Еженедельный мониторинг SEO-сайтов: аудит + письмо при изменении.
const prisma = require("./db");
const redis = require("./redis");
const { auditPageUrl } = require("./utils/seoPageAudit");
const mailer = require("./mailer");

async function runDue() {
  const sites = await prisma.seoSite.findMany({
    where: {
      status: "verified",
      monitoringUntil: { gt: new Date() },
      OR: [{ lastAuditAt: null }, { lastAuditAt: { lt: new Date(Date.now() - 6 * 86400000) } }],
    },
    select: { id: true, url: true, domain: true, ownerId: true },
    take: 200,
  });
  for (const site of sites) {
    try {
      const audit = await auditPageUrl(site.url);
      await prisma.seoSite.update({
        where: { id: site.id },
        data: { lastAuditAt: new Date(), lastAuditJson: JSON.stringify(audit) },
      });
      await prisma.seoSiteAudit.create({
        data: {
          siteId: site.id, score: Number(audit.score || 0), grade: audit.grade || null,
          countsJson: JSON.stringify(audit.counts || {}),
          issuesJson: JSON.stringify((audit.issues || []).slice(0, 40)),
        },
      }).catch(() => {});
      const owner = await prisma.user.findUnique({ where: { id: site.ownerId }, select: { email: true } }).catch(() => null);
      if (owner && owner.email) {
        mailer.sendMail({
          to: owner.email,
          subject: `Мониторинг SEO ${site.domain}: ${audit.score}/100`,
          html: `<h2>${site.domain}</h2><p>Оценка: <b>${audit.score}/100</b> (${audit.grade || ""})</p><p>Ошибок: ${audit.counts ? audit.counts.error : 0}, предупреждений: ${audit.counts ? audit.counts.warn : 0}</p><p><a href="https://neobrain.site/neobrain/seo/site/${site.id}">Открыть отчёт</a></p>`,
        }).catch(() => {});
      }
    } catch (e) {
      console.error("[seo-monitor]", site.id, e.message);
    }
  }
  return sites.length;
}

function start() {
  if (process.env.NODE_ENV === "test") return;
  setInterval(async () => {
    try {
      const msk = new Date(Date.now() + 3 * 3600 * 1000);
      if (msk.getUTCHours() !== 9 || msk.getUTCMinutes() > 9) return;
      const day = msk.toISOString().slice(0, 10);
      const first = await redis.set("seo-monitor:" + day, "1", "EX", 86400, "NX");
      if (first === "OK") await runDue();
    } catch (e) { console.error("[seo-monitor] schedule:", e.message); }
  }, 5 * 60 * 1000);
}

module.exports = { runDue, start };
