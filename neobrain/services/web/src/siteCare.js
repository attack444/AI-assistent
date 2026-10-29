// =============================================================================
//  Ежедневный уход за сайтом: uptime, SEO-аудит, посещения, ошибки.
//  Результат сохраняется в ProjectMemory (category=caretaker) и доступен
//  агенту через инструмент site_care.
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");
const { auditPageUrl } = require("./utils/seoPageAudit");
const llm = require("./llm");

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

// AI-план по отчёту: 1–3 конкретные правки. Тратит баланс владельца,
// поэтому запускается по кнопке или раз в день (если есть баланс).
async function aiPlan(project, report) {
  if (!report || !report.issues || !report.issues.length) {
    return { summary: "Критичных проблем не найдено — сайт в порядке.", items: [] };
  }
  const ownerId = project.ownerId;
  if (ownerId) {
    const user = await prisma.user.findUnique({ where: { id: ownerId }, select: { balanceRub: true } }).catch(() => null);
    if (!user || Number(user.balanceRub || 0) <= 0) {
      return { summary: "Недостаточно баланса для AI-плана. Пополните баланс и попробуйте снова.", items: [], skipped: "no_balance" };
    }
  }
  const prompt = [
    "Ты — аккуратный SEO/веб-инженер. По отчёту о сайте предложи 1–3 конкретные правки.",
    "Верни СТРОГО JSON без markdown:",
    '{"summary":"краткий вывод на русском","items":[{"title":"коротко","instruction":"что именно сделать агенту в проекте","safe":true}]}',
    "safe=true только для безопасных правок (title, description, alt, robots, sitemap, битые ссылки).",
    "Не предлагай удалять контент и не выдумывай факты. Отчёт:",
    JSON.stringify({ url: report.url, seo: report.seo, issues: report.issues, errors: report.errors }).slice(0, 4000),
  ].join("\n");

  try {
    const r = await llm.complete({
      taskType: "site-care",
      temperature: 0.2,
      userId: ownerId || undefined,
      projectId: project.id,
      messages: [
        { role: "system", content: "Отвечай только валидным JSON без пояснений и markdown." },
        { role: "user", content: prompt },
      ],
    });
    const raw = String(r.text || "");
    const m = raw.match(/\{[\s\S]*\}/);
    let parsed = null;
    if (m) { try { parsed = JSON.parse(m[0]); } catch (e) { /* ignore */ } }
    const items = Array.isArray(parsed && parsed.items) ? parsed.items.slice(0, 3).map((x) => ({
      title: String(x.title || "").slice(0, 120),
      instruction: String(x.instruction || "").slice(0, 800),
      safe: !!x.safe,
    })) : [];
    const plan = {
      summary: String((parsed && parsed.summary) || "Готов план правок.").slice(0, 600),
      items,
      model: r.model,
      costRub: Number(r.costRub || 0),
      checkedAt: new Date().toISOString(),
    };
    await prisma.projectMemory.create({
      data: { projectId: project.id, category: "caretaker_ai", content: JSON.stringify(plan) },
    }).catch(() => {});
    return plan;
  } catch (e) {
    return { summary: "Не удалось получить AI-план: " + e.message.slice(0, 120), items: [], error: true };
  }
}

async function latestAi(projectId) {
  const row = await prisma.projectMemory.findFirst({
    where: { projectId, category: "caretaker_ai" },
    orderBy: { createdAt: "desc" },
  }).catch(() => null);
  if (!row) return null;
  try { return JSON.parse(row.content); } catch { return null; }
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
    select: { id: true, name: true, slug: true, domain: true, published: true, status: true, ownerId: true },
    take: 500,
  });
  const out = [];
  for (const p of projects) {
    try {
      const report = await saveReport(p);
      if (process.env.SITE_CARE_DAILY_AI !== "0" && report.issues && report.issues.length) {
        await aiPlan(p, report).catch((e) => console.error("[site-care] ai:", e.message));
      }
      out.push(report);
    } catch (e) { console.error("[site-care]", p.id, e.message); }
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

module.exports = { careReport, saveReport, latestReport, aiPlan, latestAi, runAll, start };
