// =============================================================================
//  Проекты клиента: список и создание. Плюс постановка автодеплоя в очередь.
// =============================================================================
const path = require("path");
const fs = require("fs/promises");
const { z } = require("zod");
const multer = require("multer");
const AdmZip = require("adm-zip");
const prisma = require("../db");
const { addJob } = require("../queue");
const config = require("../config");

const createSchema = z.object({
  name: z.string().min(1).max(120),
  repoUrl: z.string().url().optional(),
  domain: z.string().max(200).optional(),
});

async function list(req, res) {
  const projects = await prisma.project.findMany({
    where: { ownerId: req.user.id },
    orderBy: { createdAt: "desc" },
  });
  res.json({ projects });
}

async function create(req, res) {
  const { name, repoUrl, domain } = req.body;
  const project = await prisma.project.create({
    data: { ownerId: req.user.id, name, repoUrl, domain },
  });
  res.json({ ok: true, project });
}

// Автодеплой: клонируем https:// репозиторий и публикуем статику (см. worker).
// MVP: только готовая статика (index.html), без npm install/build чужого кода.
async function deploy(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.user.id },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  if (!project.repoUrl) {
    return res.status(400).json({ error: "у проекта не указан git-репозиторий (repoUrl)" });
  }
  // Сразу помечаем "в процессе", чтобы UI не ждал, пока воркер разберёт очередь.
  await prisma.project.update({
    where: { id: project.id },
    data: { status: "deploying", lastError: null },
  });
  const taskId = await addJob("deploy", { projectId: project.id, repoUrl: project.repoUrl });
  res.status(202).json({ ok: true, task_id: taskId, queue: "deploy" });
}

// =============================================================================
//  Загрузка готового сайта ZIP-архивом — альтернатива git-репозиторию, если
//  сайт собран локально и репозитория нет ("до этого была область для
//  загрузки zip", см. запрос пользователя).
//
//  Веб-сервис только принимает и распаковывает архив в стейджинг-папку на
//  ОБЩЕМ томе SITES_ROOT (том смонтирован и в web, и в worker), а публикацию
//  (watermark, code_validator, запуск песочницы) делает worker — тот же
//  пайплайн безопасности, что и для git-репозиториев, см. services/worker.
// =============================================================================
const uploadZip = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 МБ — щедро для статического сайта
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== ".zip") {
      return cb(new Error("Нужен ZIP-архив (.zip)"));
    }
    cb(null, true);
  },
}).single("file");

// Распаковка с защитой от zip-slip (запись за пределы целевой папки через
// "../../" в имени файла внутри архива) — adm-zip 0.6+ и сам это проверяет,
// но лишняя проверка на публичном аплоаде клиентских файлов не помешает.
function safeExtract(zip, destDir) {
  const resolvedDest = path.resolve(destDir);
  for (const entry of zip.getEntries()) {
    const resolvedEntry = path.resolve(destDir, entry.entryName);
    if (!resolvedEntry.startsWith(resolvedDest + path.sep) && resolvedEntry !== resolvedDest) {
      throw new Error(`Небезопасный путь в архиве: ${entry.entryName}`);
    }
  }
  zip.extractAllTo(destDir, true);
}

async function deployZip(req, res) {
  uploadZip(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Не удалось загрузить архив" });
    if (!req.file) return res.status(400).json({ error: "Файл не найден в запросе (поле 'file')" });

    const project = await prisma.project.findFirst({ where: { id: req.params.id, ownerId: req.user.id } });
    if (!project) return res.status(404).json({ error: "проект не найден" });

    const stagingDir = path.join(config.sitesRoot, ".zip-staging", `${project.id}-${Date.now()}`);
    try {
      await fs.mkdir(stagingDir, { recursive: true });
      const zip = new AdmZip(req.file.buffer);
      safeExtract(zip, stagingDir);
    } catch (e) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      return res.status(400).json({ error: e.message || "не удалось распаковать архив" });
    }

    await prisma.project.update({
      where: { id: project.id },
      data: { status: "deploying", lastError: null },
    });
    const taskId = await addJob("deploy", { projectId: project.id, zipStagingDir: stagingDir });
    res.status(202).json({ ok: true, task_id: taskId, queue: "deploy" });
  });
}

module.exports = { list, create, deploy, createSchema, deployZip };
