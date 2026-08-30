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

module.exports = {
  enqueueAudit,
  taskStatus,
  generateMeta,
  quickCheck,
  auditSchema,
  metaSchema,
  quickCheckSchema,
};
