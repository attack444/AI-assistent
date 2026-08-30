// =============================================================================
//  SEO-инструмент: пакетный аудит URL (в фоне через worker) и генерация
//  мета-тегов (быстро, синхронно, на дешёвой модели).
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { addJob, getJobStatus } = require("../queue");
const llm = require("../llm");
const cache = require("../middleware/cache");
const { auditPageUrl } = require("../utils/seoPageAudit");

const auditSchema = z.object({
  projectId: z.string().uuid().optional(),
  urls: z.array(z.string().url()).min(1, "нужен хотя бы один URL").max(200),
});

const metaSchema = z.object({
  url: z.string().url().optional(),
  text: z.string().min(10, "дай текст страницы"),
});

const quickCheckSchema = z.object({
  url: z.string().url("нужен корректный URL"),
});

// Поставить пакетный аудит в очередь. API сразу возвращает task_id.
//
// E4-FIX: projectId — необязательный, но ЕСЛИ передан, он обязан принадлежать
// текущему пользователю. Раньше проект не проверялся на владение (IDOR):
// любой залогиненный мог подставить чужой/любой projectId. Конечного SSRF
// через URLs тут нет (worker качает только публичные адреса через fetchPublic),
// но привязка к чужому проекту — нарушение изоляции пользователей.
async function enqueueAudit(req, res) {
  const { projectId, urls } = req.body;
  if (projectId) {
    const owned = await prisma.project.findFirst({
      where: { id: projectId, ownerId: req.user.id },
      select: { id: true },
    });
    if (!owned) {
      return res.status(403).json({ error: "проект не найден или не принадлежит вам" });
    }
  }
  const taskId = await addJob("seoAudit", {
    userId: req.user.id,
    projectId: projectId || null,
    urls,
  });
  // 202 Accepted: задача принята, результат будет позже.
  res.status(202).json({ ok: true, task_id: taskId, queue: "seo-audit" });
}

// Узнать статус фоновой задачи.
async function taskStatus(req, res) {
  const { queue, id } = req.params;
  const map = { "seo-audit": "seoAudit", "game-release": "gameRelease", deploy: "deploy" };
  const status = await getJobStatus(map[queue] || queue, id);
  res.json(status);
}

async function generateMeta(req, res) {
  try {
    const { text, url } = req.body;
    const messages = [
      { role: "system", content: "Ты SEO-специалист. Верни JSON {title, description} на русском, title до 60, description до 160 символов." },
      { role: "user", content: `URL: ${url || "-"}\nТекст страницы:\n${text.slice(0, 4000)}` },
    ];
    const key = cache.key("meta-gen", messages);
    const hit = await cache.get(key);
    if (hit) {
      await llm.logCached({ taskType: "meta-gen", model: hit.model, userId: req.user.id });
      return res.json({ ...hit, cached: true });
    }
    const r = await llm.complete({ taskType: "meta-gen", messages, userId: req.user.id });
    await cache.set(key, r);
    res.json({ ...r, cached: false });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
}

// Публичная быстрая проверка одной страницы (без входа).
async function quickCheck(req, res) {
  const { url } = req.body;
  const result = await auditPageUrl(url);
  res.json({ ok: true, ...result });
}

// Список сохранённых отчётов аудита (для личного кабинета). Только свои.
async function listReports(req, res) {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const reports = await prisma.seoAuditReport.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      title: true,
      urlCount: true,
      withIssues: true,
      createdAt: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });
  res.json({
    ok: true,
    reports: reports.map((r) => ({
      ...r,
      project: r.project?.name || null,
      clean: Math.max(r.urlCount - r.withIssues, 0),
    })),
  });
}

// Экспорт отчёта в PDF: отдаём application/pdf (inline). Только свои отчёты.
async function reportPdf(req, res) {
  const report = await prisma.seoAuditReport.findFirst({
    where: { id: req.params.id, userId: req.user.id },
    select: { id: true, title: true, createdAt: true, summary: true, results: true, urlCount: true, withIssues: true },
  });
  if (!report) return res.status(404).json({ error: "отчёт не найден" });
  try {
    const pdf = require("../utils/pdf");
    const buf = await pdf.buildSeoAuditPdf(report);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="seo-audit-${report.id.slice(0, 8)}.pdf"`);
    res.setHeader("Content-Length", buf.length);
    res.send(buf);
  } catch (err) {
    console.error("[seo] не удалось собрать PDF:", err.message);
    res.status(502).json({ error: "не удалось собрать PDF-отчёт" });
  }
}

module.exports = {
  enqueueAudit,
  taskStatus,
  generateMeta,
  quickCheck,
  listReports,
  reportPdf,
  auditSchema,
  metaSchema,
  quickCheckSchema,
};
