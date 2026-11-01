// =============================================================================
//  SEO-инструмент: пакетный аудит URL (в фоне через worker) и генерация
//  мета-тегов (быстро, синхронно, на дешёвой модели).
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { addJob, getJobStatusForUser } = require("../queue");
const llm = require("../llm");
const cache = require("../middleware/cache");
const { recordEvent } = require("../utils/analytics");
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

const auditOneSchema = z.object({
  url: z.string().url("нужен корректный URL"),
  projectId: z.string().uuid().optional(),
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
  recordEvent(req, res, "seo_audit_enqueued", { urls: urls.length });
}

// Узнать статус фоновой задачи.
// Проверка владельца обязательна: id задач BullMQ автоинкрементные, а
// job.returnvalue содержит результат аудита (URL, мета). До правки любой
// авторизованный мог перебрать id и прочитать чужой результат (IDOR).
async function taskStatus(req, res) {
  const map = { "seo-audit": "seoAudit", "game-release": "gameRelease", deploy: "deploy" };
  const status = await getJobStatusForUser(map[req.params.queue] || req.params.queue, req.params.id, req.user);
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
// ТЗ п.3: одинаковый URL → отдаём результат из Redis-кэша (6 часов), а не
// качаем страницу заново. Ускоряет ответ с ~5 сек до ~50 мс и снижает
// нагрузку на сервер и на проверяемые сайты.
const QUICK_CHECK_TTL_SEC = 6 * 60 * 60; // 6 часов (ТЗ: 1-24ч)
async function quickCheck(req, res) {
  const { url } = req.body;
  const key = cache.key("seo-quickcheck", { url });
  try {
    const hit = await cache.get(key);
    if (hit) return res.json({ ok: true, ...hit, cached: true });
    const result = await auditPageUrl(url);
    // Кэшируем только успешный снимок; недоступные страницы не запоминаем
    // (они могут «ожить» — иначе пользователь часами видел бы устаревшую ошибку).
    if (result.ok) await cache.set(key, result, QUICK_CHECK_TTL_SEC);
    res.json({ ok: true, ...result, cached: false });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
}

// Аудит одного URL — синхронный, с полным списком issues/hints для кнопки
// «Исправить в IDE». В отличие от пакетного аудита не создаёт BullMQ-задачу,
// поэтому клиент сразу получает контекст для AgentTask.
async function auditOne(req, res) {
  let projectId = req.body.projectId || null;
  if (projectId) {
    const owned = await prisma.project.findFirst({ where: { id: projectId, ownerId: req.user.id }, select: { id: true } });
    if (!owned) return res.status(403).json({ error: "проект не найден или не принадлежит вам" });
  }
  try {
    const result = await auditPageUrl(req.body.url);
    result.projectId = projectId;
    result.issues = (result.issues || []).map((i) => ({
      level: i.level,
      group: i.group,
      key: i.key,
      message: i.message,
      hint: i.hint || "",
    }));
    res.json({ ok: true, result });
    recordEvent(req, res, "seo_audit_one", { projectId });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
}

// Список сохранённых отчётов аудита (для личного кабинета). Только свои.
async function listReports(req, res) {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const [reports, total] = await Promise.all([
    prisma.seoAuditReport.findMany({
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
    }),
    prisma.seoAuditReport.count({ where: { userId: req.user.id } }),
  ]);
  res.json({
    ok: true,
    total,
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
  quickCheckSchema,
  auditOneSchema,
  auditOne,
  metaSchema,
  quickCheckSchema,
};
