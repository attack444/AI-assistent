// =============================================================================
//  Ежедневный уход за сайтом: uptime, SEO-аудит, посещения, ошибки.
//  Результат сохраняется в ProjectMemory (category=caretaker) и доступен
//  агенту через инструмент site_care.
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");
const { auditPageUrl } = require("./utils/seoPageAudit");

function siteUrl(project) {
  if (project.domain) return `https://${project.domain}/`;
  if (project.slug) return `https://${project.slug}.neobrain.site/`;
  return null;
}

async function careReport(project) {
  const url = siteUrl(project);
  const since = new Date(Date.now() - 7 * 86400000);
  const [visitsWeek, visitsToday, errors] = await Promise.all([
    prisma.projectVisit.count({ where: { projectId: project.id, createdAt: { gte: since } } }).catch(() => 0),
    prisma.projectVisit.count({ where: { projectId: project.id, createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } } }).catch(() => 0),
    prisma.projectError.findMany({ where: { projectId: project.id }, orderBy: { createdAt: "desc" }, take: 5, select: { message: true, createdAt: true } }).catch(() => []),
  ]);

  let seo = null;
  if (project.published && url) {
    seo = await auditPageUrl(url).catch((e) => ({ ok: false, score: 0, grade: "ошибка", error: e.message, issues: [] }));
  }

  const issues = (seo && seo.issues || [])
    .filter((i) => i.level === "error" || i.level === "warn")
    .slice(0, 8)
    .map((i) => ({ level: i.level, message: i.message, hint: i.hint || "" }));

  return {
    projectId: project.id,
    name: project.name,
    url,
    published: !!project.published,
    status: project.status,
    uptime: seo ? { ok: !!seo.ok, status: seo.status || 0, ms: seo.ms || 0 } : null,
    seo: seo ? { score: seo.score, grade: seo.grade, counts: seo.counts } : null,
    visits: { today: visitsToday, week: visitsWeek },
    errors,
    issues,
    checkedAt: new Date().toISOString(),
  };
}

async function saveReport(project) {
  const report = await careReport(project);
  await prisma.projectMemory.create({
    data: {
      projectId: project.id,
      category: "caretaker",
      content: JSON.stringify(report),
    },
  }).catch(() => {});
  return report;
}

async function latestReport(projectId) {
  const row = await prisma.projectMemory.findFirst({
    where: { projectId, category: "caretaker" },
    orderBy: { createdAt: "desc" },
  }).catch(() => null);
  if (!row) return null;
  try { return JSON.parse(row.content); } catch { return null; }
}

async function runAll() {
  const projects = await prisma.project.findMany({
    where: { published: true },
    select: { id: true, name: true, slug: true, domain: true, published: true, status: true },
    take: 500,
  });
  const out = [];
  for (const p of projects) {
    try { out.push(await saveReport(p)); } catch (e) { console.error("[site-care]", p.id, e.message); }
  }
  return out;
}

function start() {
  if (process.env.NODE_ENV === "test") return;
  setInterval(async () => {
    try {
      const now = new Date(Date.now() + 3 * 3600 * 1000); // MSK
      if (now.getUTCHours() !== 8 || now.getUTCMinutes() > 9) return;
      const day = now.toISOString().slice(0, 10);
      const first = await redis.set("site-care:" + day, "1", "EX", 86400, "NX");
      if (first === "OK") await runAll();
    } catch (e) { console.error("[site-care] schedule:", e.message); }
  }, 5 * 60 * 1000);
}

module.exports = { careReport, saveReport, latestReport, runAll, start };
