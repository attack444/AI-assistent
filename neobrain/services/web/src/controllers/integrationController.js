// =============================================================================
//  ПУБЛИЧНЫЙ API ДЛЯ ИНТЕГРАЦИЙ (ТЗ п.5).
//
//    POST /api/integrations/audit   — SEO-аудит списка URL (асинхронно,
//                                     возвращает task_id; результат — в
//                                     GET /api/integrations/status/:queue/:id);
//    POST /api/integrations/deploy  — деплой сайта из git-репозитория
//                                     (создаёт проект + ставит в очередь);
//    POST /api/integrations/fix     — AI-правка фрагмента кода (синхронно,
//                                     как /api/agent/run, но через ключ).
//
//  Аутентификация — заголовок:
//      Authorization: Bearer nb_<32 hex>
//  Ключ создаётся в личном кабинете (POST /api/integrations/keys). Секрет
//  хранится только как SHA-256 (см. apiKeyController.sha256), поэтому здесь
//  ищем по хэшу, а не по самому ключу. Невалидный/истёкший/отозванный ключ
//  → 401. Rate-limit навешивается на уровне роута (см. routes/neobrain.js).
// =============================================================================
const { z } = require("zod");
const prisma = require("../db");
const { addJob } = require("../queue");
const llm = require("../llm");
const cache = require("../middleware/cache");
const agentC = require("./agentController");
const { sha256 } = require("./apiKeyController");

// --- Схемы валидации ---
const repoUrlSchema = z.string().url("нужен корректный git-URL").refine((url) => {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.startsWith("169.254.") || host.startsWith("10.") || host.startsWith("192.168.") || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)) {
      return false;
    }
    return true;
  } catch { return false; }
}, { message: "URL не должен указывать на внутренние ресурсы" });

const auditSchema = z.object({
  urls: z.array(z.string().url()).min(1, "нужен хотя бы один URL").max(200),
  projectId: z.string().uuid().optional(),
});
const deploySchema = z.object({
  name: z.string().min(1).max(120),
  repoUrl: repoUrlSchema,
  domain: z.string().max(200).optional(),
});
const fixSchema = z.object({
  code: z.string().min(1, "дай код для правки").max(40000),
  instruction: z.string().min(1, "опиши, что исправить").max(4000),
  projectId: z.string().uuid().optional(),
});

// Аутентификация по Bearer-ключу: прикрепляет req.user, обновляет lastUsedAt.
async function requireApiKey(req, res, next) {
  const header = req.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return res.status(401).json({ error: "нужен заголовок Authorization: Bearer <ключ>" });

  const secret = match[1].trim();
  if (!secret.startsWith("nb_") || secret.length < 16) {
    return res.status(401).json({ error: "некорректный формат ключа" });
  }

  const key = await prisma.apiKey.findUnique({ where: { tokenHash: sha256(secret) } });
  if (!key) return res.status(401).json({ error: "ключ не найден" });
  if (key.revokedAt) return res.status(401).json({ error: "ключ отозван" });
  if (key.expiresAt && key.expiresAt < new Date()) {
    return res.status(401).json({ error: "ключ истёк" });
  }

  // Последнее использование — для дашборда в кабинете.
  await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});

  const user = await prisma.user.findUnique({ where: { id: key.userId } });
  if (!user) return res.status(401).json({ error: "пользователь не найден" });
  req.user = user;
  req.apiKey = key;
  next();
}

// --- POST /api/integrations/audit ---
async function audit(req, res) {
  const { urls, projectId } = req.body;
  if (projectId) {
    const owned = await prisma.project.findFirst({
      where: { id: projectId, ownerId: req.user.id },
      select: { id: true },
    });
    if (!owned) return res.status(403).json({ error: "проект не найден или не принадлежит вам" });
  }
  const taskId = await addJob("seoAudit", { userId: req.user.id, projectId: projectId || null, urls });
  res.status(202).json({ ok: true, task_id: taskId, queue: "seo-audit" });
}

// --- POST /api/integrations/deploy ---
async function deploy(req, res) {
  const { name, repoUrl, domain } = req.body;
  const project = await prisma.project.create({
    data: { ownerId: req.user.id, name, repoUrl, domain },
  });
  const taskId = await addJob("deploy", { projectId: project.id, repoUrl });
  res.status(202).json({ ok: true, task_id: taskId, queue: "deploy", project_id: project.id });
}

// --- POST /api/integrations/fix ---
// Синхронный вызов агента (не SSE): принимает код + инструкцию, возвращает
// исправленный код. Те же кэш/биллинг, что и /api/agent/run.
async function fix(req, res) {
  const { code, instruction, projectId } = req.body;
  const userId = req.user.id;

  const messages = await agentC.buildMessages({
    instruction: instruction + "\n\nКод для правки:\n```\n" + code + "\n```",
    diffText: "",
    attachments: [],
    userId,
    projectId: projectId || null,
    history: [],
    settings: undefined,
  });

  const cacheKey = cache.key("agent", messages);
  const cached = await cache.get(cacheKey);
  if (cached) {
    await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId: projectId || null });
    return res.json({ ok: true, result: cached.text, model: cached.model, cached: true });
  }

  const result = await llm.complete({ taskType: "agent", messages, userId, projectId: projectId || null });
  await cache.set(cacheKey, result);
  await agentC.saveAgentTask({
    userId,
    projectId: projectId || null,
    instruction: instruction.slice(0, 4000),
    result: result.text,
    model: result.model,
    costRub: result.costRub,
  });
  res.json({ ok: true, result: result.text, model: result.model, costRub: result.costRub, cached: false });
}

// --- GET /api/integrations/status/:queue/:id — статус фоновой задачи ---
// Владелец проверяется: ключ API принадлежит пользователю (requireApiKey
// кладёт его в req.user), а id задач BullMQ перебираются по инкременту.
async function taskStatus(req, res) {
  const { getJobStatusForUser } = require("../queue");
  const map = { "seo-audit": "seoAudit", "game-release": "gameRelease", deploy: "deploy" };
  const status = await getJobStatusForUser(
    map[req.params.queue] || req.params.queue,
    req.params.id,
    req.user
  );
  res.json(status);
}

module.exports = {
  requireApiKey,
  auditSchema,
  deploySchema,
  fixSchema,
  audit,
  deploy,
  fix,
  taskStatus,
};
