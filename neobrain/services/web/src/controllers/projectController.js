// =============================================================================
//  Проекты клиента: список и создание. Плюс постановка автодеплоя в очередь.
// =============================================================================
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const execFileP = promisify(execFile);
const dns = require("dns").promises;
const fs = require("fs/promises");
const { z } = require("zod");
const multer = require("multer");
const AdmZip = require("adm-zip");
const prisma = require("../db");
const redis = require("../redis");
const { addJob } = require("../queue");
const config = require("../config");
const { slugify } = require("../utils/slugify");
const { recordEvent } = require("../utils/analytics");
const gitUtils = require("../utils/git");
const projectTemplates = require("../projectTemplates");
const domainService = require("../domainService");
const { effectivePlan, GB } = require("../hostingLimits");
const { dirSize } = require("../utils/dirSize");
const { fetchPublic } = require("../utils/ssrf");

const repoUrlSchema = z
  .string()
  .trim()
  .max(500, "git-URL длиннее 500 символов")
  .url("нужен корректный git-URL")
  .refine((url) => Buffer.byteLength(url, "utf8") <= 2048, { message: "git-URL слишком длинный" })
  .refine((url) => {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    // Не принимаем токены/пароли в URL: они попадут в Project.repoUrl,
    // stderr git и ответ об ошибке.
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    const allowedHosts = new Set(["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"]);
    if (!allowedHosts.has(host)) return false;
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.startsWith("169.254.") || host.startsWith("10.") || host.startsWith("192.168.") || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)) {
      return false;
    }
    return true;
  } catch { return false; }
}, { message: "разрешены публичные https-репозитории GitHub, GitLab, Bitbucket и Codeberg" });

const access = require("../utils/workspaceAccess");
const createSchema = z.object({
  name: z.string().min(1).max(120),
  repoUrl: repoUrlSchema.optional().or(z.literal("")),
  template: z.enum(["landing", "python-api", "automation"]).optional(),
  domain: z.string().max(200).optional().or(z.literal("")),
  type: z.enum(["static", "dynamic"]).default("static"),
  workspaceId: z.string().uuid().optional(),
});

async function list(req, res) {
  const projects = await prisma.project.findMany({
    where: await access.projectWhere(req.user.id),
    orderBy: { createdAt: "desc" },
  });
  // Роль нужна UI, чтобы не показывать editor/viewer кнопки удаления и домена.
  const withRole = await Promise.all(projects.map(async (p) => {
    const row = await access.roleForProject(p.id, req.user.id).catch(() => null);
    return { ...p, role: row?.role || "viewer" };
  }));
  res.json({ projects: withRole });
}

async function create(req, res) {
  const { name, repoUrl, template, domain, type } = req.body;
  const personal = await access.ensurePersonalWorkspace(req.user.id);
  const workspaceId = req.body.workspaceId || personal.id;
  const role = await access.roleForWorkspace(workspaceId, req.user.id);
  if (!access.atLeast(role, "editor")) {
    return res.status(403).json({ error: "нет прав создавать проекты в этом workspace" });
  }
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { ownerId: true } });
  if (!workspace) return res.status(404).json({ error: "workspace не найден" });
  const projectType = type === "dynamic" ? "dynamic" : "static";
  const tpl = template ? projectTemplates.get(template) : null;
  if (template && !tpl) return res.status(400).json({ error: "неизвестный шаблон проекта" });

  const project = await prisma.project.create({
    data: {
      ownerId: workspace.ownerId,
      workspaceId,
      name,
      repoUrl: repoUrl || null,
      domain: domain || null,
      type: tpl ? tpl.type : projectType,
    },
  });

  const dir = path.join(config.sitesRoot, project.id);
  try {
    await fs.mkdir(dir, { recursive: true });

    if (repoUrl) {
      // Реальный импорт: клонируем публичный репозиторий в папку проекта.
      // URL уже прошёл allowlist-валидацию (https + известные Git-хосты).
      try {
        await fs.rm(dir, { recursive: true, force: true });
        await gitUtils.clonePublicRepo(repoUrl, dir);
      } catch (cloneErr) {
        await prisma.project.delete({ where: { id: project.id } }).catch(() => {});
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
        const detail = String(cloneErr.stderr || cloneErr.message || "").trim().slice(0, 300);
        return res.status(422).json({ error: "Не удалось клонировать репозиторий" + (detail ? `: ${detail}` : "") });
      }
    } else if (tpl) {
      await projectTemplates.apply(tpl.key, dir);
    } else {
      // Новый пустой проект должен открываться осмысленной страницей.
      const starter = path.join(dir, "index.html");
      const tplHtml = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${String(name).replace(/[<>&]/g, "")}</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      background: #0f172a; color: #e2e8f0; padding: 24px;
    }
    .card { max-width: 560px; text-align: center; }
    h1 { font-size: clamp(1.6rem, 4vw, 2.4rem); margin: 0 0 12px; letter-spacing: -.02em; }
    p { margin: 0 0 20px; color: #94a3b8; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 6px; font-size: .9em; }
  </style>
</head>
<body>
  <main class="card">
    <h1>${String(name).replace(/[<>&]/g, "")}</h1>
    <p>Проект создан. Откройте NeoBrain IDE и опишите задачу — агент напишет код и обновит эту страницу.</p>
    <p><code>index.html</code> — стартовый файл, его можно менять в редакторе.</p>
  </main>
</body>
</html>`;
      await fs.writeFile(starter, tplHtml, "utf8");
    }
  } catch (e) {
    console.error("[create] files:", e.message);
    await prisma.project.delete({ where: { id: project.id } }).catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    return res.status(500).json({ error: "Не удалось подготовить файлы проекта" });
  }

  try {
    let baseSlug = (slugify(name) || "site").slice(0, 40);
    if (baseSlug === "news") baseSlug = "site"; // slugify по умолчанию даёт "news"
    let slug = baseSlug;
    let attempt = 0;
    while (attempt < 5) {
      const exists = await prisma.project.findUnique({ where: { slug } });
      if (!exists) break;
      slug = baseSlug + "-" + project.id.slice(0, 4) + (attempt > 0 ? "-" + attempt : "");
      attempt++;
    }
    const updated = await prisma.project.update({
      where: { id: project.id },
      data: { slug },
    });
    project.slug = updated.slug;
  } catch (e) {
    console.error("[create] slug:", e.message);
  }

  res.json({ ok: true, project });
  recordEvent(req, res, "project_created", { name, type: projectType });
}

// Автодеплой: клонируем https:// репозиторий и публикуем статику (см. worker).
// MVP: только готовая статика (index.html), без npm install/build чужого кода.
async function deploy(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  if (!project.repoUrl) {
    return res.status(400).json({ error: "у проекта не указан git-репозиторий (repoUrl)" });
  }
  // Авто-бэкап текущей версии перед деплоем (не блокирует при ошибке).
  await makeBackup(project.id).catch((e) => console.error("[backup] auto:", e.message));
  // Сразу помечаем "в процессе", чтобы UI не ждал, пока воркер разберёт очередь.
  await prisma.project.update({
    where: { id: project.id },
    data: { status: "deploying", lastError: null },
  });
  const taskId = await addJob("deploy", { projectId: project.id, repoUrl: project.repoUrl, type: project.type });
  res.status(202).json({ ok: true, task_id: taskId, queue: "deploy" });
  recordEvent(req, res, "deploy_started", { projectId: project.id });
}

// Публикация проекта: деплой должен быть успешен (status: "live"),
// затем создаётся поддомен <slug>.neobrain.site.
async function publish(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  if (project.status !== "live") {
    return res.status(400).json({ error: "сначала задеплойте проект — сейчас он не задеплоен" });
  }
  if (project.published) {
    return res.json({ ok: true, already: true, published: true });
  }
  const taskId = await addJob("deploy", { projectId: project.id, action: "publish" });
  res.status(202).json({ ok: true, task_id: taskId, queue: "deploy", action: "publish" });
  recordEvent(req, res, "project_publish_started", { projectId: project.id });
}

// Снятие с публикации: поддомен перестаёт отдавать сайт (410).
// Деплой и /p/<id>/ остаются — проект можно снова опубликовать.
async function unpublish(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  if (!project.published) {
    return res.json({ ok: true, already: true, published: false });
  }
  const taskId = await addJob("deploy", { projectId: project.id, action: "unpublish" });
  res.status(202).json({ ok: true, task_id: taskId, queue: "deploy", action: "unpublish" });
  recordEvent(req, res, "project_unpublish_started", { projectId: project.id });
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
  const entries = zip.getEntries();
  if (entries.length > 5000) throw new Error("слишком много файлов в архиве");
  let declaredBytes = 0;
  for (const entry of entries) {
    // .git внутри клиентского проекта — это не файлы проекта, а источник RCE
    // через hooks/fsmonitor. Редактор и агент тоже не должны его трогать.
    if (/(^|[\\/])\.git([\\/]|$)/i.test(entry.entryName)) {
      throw new Error("папка .git в архиве запрещена");
    }
    const mode = (Number(entry.attr) >>> 16) & 0xF000;
    if (mode === 0xA000) throw new Error("симлинки в архиве запрещены");
    declaredBytes += Number(entry.header?.size) || 0;
    const resolvedEntry = path.resolve(destDir, entry.entryName);
    if (!resolvedEntry.startsWith(resolvedDest + path.sep) && resolvedEntry !== resolvedDest) {
      throw new Error(`Небезопасный путь в архиве: ${entry.entryName}`);
    }
  }
  if (declaredBytes > 50 * 1024 * 1024) throw new Error("архив распаковывается больше 50 МБ");
  zip.extractAllTo(destDir, true);
}

async function importZip(req, res) {
  uploadZip(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Не удалось загрузить архив" });
    if (!req.file) return res.status(400).json({ error: "Файл не найден в запросе (поле 'file')" });

    const workspace = req.body.workspaceId
      ? await prisma.workspace.findUnique({ where: { id: String(req.body.workspaceId) }, select: { id: true, ownerId: true } })
      : await access.ensurePersonalWorkspace(req.user.id);
    if (!workspace) return res.status(404).json({ error: "workspace не найден" });
    const role = await access.roleForWorkspace(workspace.id, req.user.id);
    if (!access.atLeast(role, "editor")) return res.status(403).json({ error: "нет прав создавать проекты" });

    const cleanName = String(req.body.name || req.file.originalname.replace(/\.zip$/i, "") || "Импортированный проект")
      .replace(/[<>&]/g, "").trim().slice(0, 120) || "Импортированный проект";
    const project = await prisma.project.create({
      data: { ownerId: workspace.ownerId, workspaceId: workspace.id, name: cleanName, type: "static" },
    });
    const dir = path.join(config.sitesRoot, project.id);
    const stagingDir = path.join(config.sitesRoot, ".zip-staging", `${project.id}-${Date.now()}`);
    try {
      const zip = new AdmZip(req.file.buffer);
      const unpacked = zip.getEntries().reduce((sum, e) => sum + Number((e.header && e.header.size) || 0), 0);
      if (unpacked > 50 * 1024 * 1024) {
        throw new Error("Архив распаковывается больше 50 МБ");
      }
      await fs.mkdir(stagingDir, { recursive: true });
      safeExtract(zip, stagingDir);
      const extractedBytes = await dirSize(stagingDir);
      if (extractedBytes > 50 * 1024 * 1024) {
        throw new Error("Архив распаковывается больше 50 МБ");
      }
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(path.dirname(dir), { recursive: true });
      await fs.rename(stagingDir, dir);
      res.status(201).json({ ok: true, project });
    } catch (e) {
      await prisma.project.delete({ where: { id: project.id } }).catch(() => {});
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      return res.status(400).json({ error: e.message || "не удалось импортировать архив" });
    }
  });
}

async function exportGit(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, name: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const dir = path.join(config.sitesRoot, project.id);
  try { await fs.access(dir); } catch { return res.status(404).json({ error: "в проекте пока нет файлов" }); }

  const safeName = String(project.name || "project").replace(/[^\wа-яА-ЯёЁ-]+/g, "_").slice(0, 40) || "project";
  const outDir = path.join(config.sitesRoot, ".exports");
  const outPath = path.join(outDir, `${project.id}-${Date.now()}.bundle`);
  try {
    await fs.mkdir(outDir, { recursive: true });
    await gitUtils.createBundle(dir, outPath);
  } catch (e) {
    await fs.rm(outPath, { force: true }).catch(() => {});
    return res.status(400).json({ error: e.message || "не удалось собрать Git bundle" });
  }
  res.setHeader("Cache-Control", "no-store");
  res.download(outPath, `${safeName}.bundle`, () => {
    fs.rm(outPath, { force: true }).catch(() => {});
  });
}

async function deployZip(req, res) {
  uploadZip(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Не удалось загрузить архив" });
    if (!req.file) return res.status(400).json({ error: "Файл не найден в запросе (поле 'file')" });

    const project = await prisma.project.findFirst({ where: { id: req.params.id, ownerId: req.projectOwnerId } });
    if (!project) return res.status(404).json({ error: "проект не найден" });

    const stagingDir = path.join(config.sitesRoot, ".zip-staging", `${project.id}-${Date.now()}`);
    const plan = await effectivePlan(req.user.id);
    try {
      const zip = new AdmZip(req.file.buffer);
      // Zip-bomb: считаем распакованный размер ДО извлечения.
      const unpacked = zip.getEntries().reduce((sum, e) => sum + Number((e.header && e.header.size) || 0), 0);
      if (unpacked > plan.diskBytes) {
        return res.status(413).json({
          error: `Архив распаковывается в ${Math.round((unpacked / GB) * 10) / 10} ГБ — больше лимита тарифа «${plan.name}» (${Math.round(plan.diskBytes / GB)} ГБ).`,
          limitBytes: plan.diskBytes,
          bytes: unpacked,
        });
      }
      await fs.mkdir(stagingDir, { recursive: true });
      safeExtract(zip, stagingDir);
    } catch (e) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      return res.status(400).json({ error: e.message || "не удалось распаковать архив" });
    }

    await makeBackup(project.id).catch((e) => console.error("[backup] auto:", e.message));
    const zipBytes = await dirSize(stagingDir);
    if (zipBytes > plan.diskBytes) {
      await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      return res.status(413).json({
        error: `Архив больше лимита диска тарифа «${plan.name}» (${Math.round(plan.diskBytes / GB)} ГБ). Подключите тариф выше.`,
        limitBytes: plan.diskBytes,
        bytes: zipBytes,
      });
    }

    await prisma.project.update({
      where: { id: project.id },
      data: { status: "deploying", lastError: null },
    });
    const taskId = await addJob("deploy", { projectId: project.id, zipStagingDir: stagingDir, type: project.type });
    res.status(202).json({ ok: true, task_id: taskId, queue: "deploy" });
  });
}

// =============================================================================
//  Деплой "из коробки чата": сайт собран прямо в папке проекта (SITES_ROOT/
//  <projectId> через IDE-API /api/projects/:id/file), не нужно ни git-клона,
//  ни ZIP. Worker в режиме source:"local" прогоняет тот же пайплайн
//  (watermark, code_validator, песочница) по месту, без копирования.
// =============================================================================
async function deployLocal(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  await makeBackup(project.id).catch((e) => console.error("[backup] auto:", e.message));
  await prisma.project.update({
    where: { id: project.id },
    data: { status: "deploying", lastError: null },
  });
  const taskId = await addJob("deploy", { projectId: project.id, source: "local", type: project.type });
  res.status(202).json({ ok: true, task_id: taskId, queue: "deploy", source: "local" });
}

// =============================================================================
//  Удаление проекта (кнопка «Удалить» на странице «Мои сайты»). Убираем запись
//  из БД и папку SITES_ROOT/<id> (общий том web+worker). Изолированный
//  Sandbox-контейнер site-<id> снимает worker — у web-контейнера нет
//  docker.sock, поэтому кладём в очередь deploy короткую задачу
//  action:"delete" (см. services/worker, ветка в deploy-job).
// =============================================================================
async function remove(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  // 1) Убираем запись из БД — проект сразу исчезает из списка «Мои сайты».
  await prisma.project.delete({ where: { id: project.id } });

  // 2) Удаляем папку сайта, тестовую копию и бэкапы проекта.
  await Promise.all([
    fs.rm(path.join(config.sitesRoot, project.id), { recursive: true, force: true }).catch(() => {}),
    fs.rm(path.join(config.sitesRoot, project.id + "-stage"), { recursive: true, force: true }).catch(() => {}),
    fs.rm(path.join(config.sitesRoot, ".backups", project.id), { recursive: true, force: true }).catch(() => {}),
  ]);

  // 3) Снимаем Sandbox-контейнер site-<id> — делегируем воркеру (docker есть
  //    только у него). Даже если задача упадёт, контейнер без проекта не
  //    представляет угрозы, а следующий деплой этого id сам сделает docker rm.
  const taskId = await addJob("deploy", { projectId: project.id, action: "delete" }).catch(() => null);

  res.json({ ok: true, removed: true, task_id: taskId || null });
}

// Откат проекта на 1 коммит назад (Git rollback) + автодеплой.
async function rollback(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const dir = path.join(config.sitesRoot, project.id);
  const result = await gitUtils.rollback(dir, 1);

  if (!result.ok) {
    return res.status(400).json({ error: "Не удалось откатить: " + (result.error || "нет истории изменений") });
  }

  // Если проект опубликован — передеплоим, чтобы изменения вступили в силу
  let taskId = null;
  if (project.status === "live") {
    taskId = await addJob("deploy", { projectId: project.id, source: "local", type: project.type }).catch(() => null);
    await prisma.project.update({
      where: { id: project.id },
      data: { status: "deploying", lastError: null },
    });
  }

  recordEvent(req, res, "project_rollback", { projectId: project.id });
  res.json({ ok: true, message: result.message, task_id: taskId });
}


// История версий проекта (Git) и восстановление выбранной версии.
async function versions(req, res) {
  const project = await prisma.project.findFirst({ where: { id: req.params.id, ownerId: req.projectOwnerId }, select: { id: true } });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const dir = path.join(config.sitesRoot, project.id);
  await gitUtils.ensureGitRepo(dir).catch(() => {});
  const list = await gitUtils.logVersions(dir, 30);
  res.json({ ok: true, versions: list });
}

// =============================================================================
//  Фаза 2.2: diff последней задачи агента (?from=<sha> — от указанной версии)
//  и «Отклонить» (POST /revert) — git revert последнего Agent-коммита.
// =============================================================================
async function diffProject(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const dir = path.join(config.sitesRoot, project.id);
  await gitUtils.ensureGitRepo(dir).catch(() => {});
  try {
    const info = req.query.from
      ? await gitUtils.diffFrom(dir, String(req.query.from))
      : await gitUtils.lastAgentChange(dir);
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, ...info });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}

async function revertProject(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const dir = path.join(config.sitesRoot, project.id);
  let result;
  try {
    result = await gitUtils.revertLast(dir);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }

  let taskId = null;
  if (project.status === "live") {
    taskId = await addJob("deploy", { projectId: project.id, source: "local", type: project.type }).catch(() => null);
    await prisma.project.update({
      where: { id: project.id },
      data: { status: "deploying", lastError: null },
    });
  }

  recordEvent(req, res, "project_revert", { projectId: project.id, reverted: result.reverted });
  res.json({ ok: true, ...result, task_id: taskId });
}

// =============================================================================
//  Экспорт проекта ZIP-архивом (2026-10-31).
//  Хостинг убираем из продукта, поэтому «забрать свою работу» — основной
//  сценарий: клиент скачивает проект и распоряжается им сам (или пушит в
//  GitHub). .git и staging-мусор в архив не попадают.
// =============================================================================
async function exportZip(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, name: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const dir = path.join(config.sitesRoot, project.id);
  // fs здесь — promises-API (нет existsSync): проверяем доступ через access.
  try { await fs.access(dir); } catch { return res.status(404).json({ error: "в проекте пока нет файлов" }); }

  const zip = new AdmZip();
  zip.addLocalFolder(dir);
  // Служебное не отдаём: история git, staging загрузок, служебные каталоги.
  zip.getEntries()
    .filter((e) => /(^|\/)\.git(\/|$)/.test(e.entryName) || e.entryName.startsWith(".zip-staging") || e.entryName.startsWith(".backups"))
    .forEach((e) => { try { zip.deleteFile(e.entryName); } catch { /* уже удалён вместе с каталогом */ } });

  const buf = zip.toBuffer();
  const MAX_BYTES = 50 * 1024 * 1024;
  if (buf.length > MAX_BYTES) {
    return res.status(413).json({ error: "Проект больше 50 МБ — заберите его через GitHub" });
  }

  const safeName = String(project.name || "project").replace(/[^\wа-яА-ЯёЁ-]+/g, "_").slice(0, 40) || "project";
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(safeName)}.zip"`);
  res.setHeader("Content-Length", buf.length);
  res.setHeader("Cache-Control", "no-store");
  return res.send(buf);
}

async function restoreVersion(req, res) {  const project = await prisma.project.findFirst({ where: { id: req.params.id, ownerId: req.projectOwnerId } });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const dir = path.join(config.sitesRoot, project.id);
  try {
    await gitUtils.resetTo(dir, req.params.hash);
    let taskId = null;
    if (project.status === "live") {
      taskId = await addJob("deploy", { projectId: project.id, source: "local", type: project.type }).catch(() => null);
      await prisma.project.update({ where: { id: project.id }, data: { status: "deploying", lastError: null } });
    }
    res.json({ ok: true, restored: req.params.hash, task_id: taskId });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}

// Визуальная проверка: скриншоты + переполнение/битые картинки.
async function visualCheck(req, res) {
  try {
    const visual = require("../visualCheck");
    const data = await visual.checkProject(req.params.id, req.user.id);
    res.json({ ok: true, ...data });
  } catch (e) {
    res.status(502).json({ error: e.message.slice(0, 240) });
  }
}

async function visualImage(req, res) {
  const project = await prisma.project.findFirst({ where: { id: req.params.id, ownerId: req.projectOwnerId }, select: { id: true } });
  if (!project) return res.status(404).end();
  const visual = require("../visualCheck");
  const file = await visual.screenshotPath(project.id, req.params.kind);
  res.sendFile(file, { headers: { "Cache-Control": "no-store" } }, (err) => {
    if (err) res.status(404).end();
  });
}

// --- Домены (поддомен + свой домен) ---

// GET /api/projects/:id/domain — статус домена проекта.
async function getDomain(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, name: true, slug: true, domain: true, type: true, status: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  
  let subdomain = null;
  if (project.slug) {
    const job = await domainService.getJobStatus(project.slug);
    subdomain = {
      slug: project.slug,
      host: `${project.slug}.${domainService.DOMAIN_ROOT}`,
      url: `https://${project.slug}.${domainService.DOMAIN_ROOT}`,
      status: job?.status || "pending",
      error: job?.error || null,
    };
  }
  
  let custom = null;
  if (project.domain) {
    // slug для custom job: custom-<slug>-<domain>
    const jobSlug = project.slug
      ? `custom-${project.slug}-${project.domain.replace(/\./g, "-")}`.slice(0, 64)
      : null;
    const job = jobSlug ? await domainService.getJobStatus(jobSlug) : null;
    custom = {
      domain: project.domain,
      url: `https://${project.domain}`,
      status: job?.status || "pending",
      error: job?.error || null,
    };
  }
  
  res.json({
    ok: true,
    projectId: project.id,
    projectType: project.type,
    projectStatus: project.status,
    subdomain,
    custom,
  });
}

// POST /api/projects/:id/domain — создать домен (поддомен или свой).
// body: { type: "subdomain" } | { type: "custom", domain: "kofe.ru" }
async function setDomain(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  
  const { type, domain } = req.body || {};
  
  if (type === "subdomain") {
    const r = await domainService.provisionSubdomain(project.id);
    if (!r.ok) return res.status(400).json({ error: r.error });
    return res.json({ ok: true, type: "subdomain", slug: r.slug, host: r.host, status: r.status });
  }
  
  if (type === "custom") {
    if (!domain) return res.status(400).json({ error: "нужен domain (например, kofe.ru)" });
    const r = await domainService.provisionCustomDomain(project.id, domain);
    if (!r.ok) return res.status(400).json({ error: r.error });
    return res.json({ ok: true, type: "custom", slug: r.slug, host: r.host, status: r.status });
  }
  
  res.status(400).json({ error: "type должен быть subdomain или custom" });
}

// Текущее состояние проекта для UI: статус деплоя, публичный URL, ошибки.
async function getDeploys(req, res) {
  // Phase 8: история деплоев проекта (DeployLog, последние 20).
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  try {
    const deploys = await prisma.deployLog.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        status: true,
        error: true,
        durationMs: true,
        trigger: true,
        createdAt: true,
      },
    });
    // Общее количество + последний успешный
    const total = await prisma.deployLog.count({ where: { projectId: project.id } });
    const lastSuccess = await prisma.deployLog.findFirst({
      where: { projectId: project.id, status: "success" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    return res.json({
      ok: true,
      total,
      lastSuccessAt: lastSuccess?.createdAt || null,
      deploys,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function getVisits(req, res) {
  // Phase 8: посещения сайта из Redis (пишет cron visits.py).
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, type: true, status: true, slug: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  if (project.type === "dynamic") {
    // Для dynamic метрики посещений — TODO (нужен другой источник)
    return res.json({ ok: true, type: "dynamic", visits: null, message: "посещения пока только для static" });
  }
  try {
    const data = await redis.hgetall("visits:" + project.id);
    if (!data || !data.updated) {
      return res.json({ ok: true, type: "static", visits: { today: 0, week: 0, updated: null } });
    }
    return res.json({
      ok: true,
      type: "static",
      visits: {
        today: Number(data.today) || 0,
        week: Number(data.week) || 0,
        updated: data.updated,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: "redis: " + err.message });
  }
}

async function getMetrics(req, res) {
  // Phase 6.4: метрики контейнера app-<id> из Redis (пишет cron metrics.py).
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, type: true, status: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  if (project.type !== "dynamic") {
    return res.json({ ok: true, type: "static", message: "метрики только для dynamic" });
  }
  try {
    const key = "metrics:app-" + project.id;
    const data = await redis.hgetall(key);
    if (!data || !data.ts) {
      return res.json({ ok: true, type: "dynamic", metrics: null, message: "нет данных (cron ещё не собрал)" });
    }
    return res.json({
      ok: true,
      type: "dynamic",
      metrics: {
        cpu: Number(data.cpu) || 0,
        memUsedMb: Number(data.memUsed) || 0,
        memLimitMb: Number(data.memLimit) || 0,
        memPct: Number(data.memPct) || 0,
        ts: data.ts,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: "redis: " + err.message });
  }
}

async function status(req, res) {
  // ВАЖНО: в модели Project нет поля updatedAt (см. prisma/schema.prisma) —
  // перечисляем только реально существующие поля, иначе Prisma валит запрос.
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: {
      id: true,
      name: true,
      repoUrl: true,
      domain: true,
      slug: true,
      type: true,
      status: true,
      deployUrl: true,
      lastError: true,
      lastDeployedAt: true,
      createdAt: true,
    },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  res.json({ project });
}


// Список памяти проекта (что агент запомнил).
async function listMemory(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true }
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const memories = await prisma.projectMemory.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
  });
  res.json({ memories });
}

// Удаление факта из памяти.
async function deleteMemory(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true }
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  await prisma.projectMemory.deleteMany({
    where: { id: req.params.memId, projectId: project.id },
  });
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------
//  Бэкапы сайта: tar.gz в <sitesRoot>/.backups/<projectId>.
//  Храним последние 7 дней (при создании чистим старые), восстановление —
//  замена папки проекта + передеплой, если сайт опубликован.
// ---------------------------------------------------------------------------
const BACKUP_RE = /^backup-\d{8}-\d{6}\.tar\.gz$/;
const BACKUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function projectDirOf(req) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return null;
  return { project, dir: path.join(config.sitesRoot, project.id) };
}

// Создаёт бэкап папки проекта. Возвращает null, если папки ещё нет.
async function makeBackup(projectId) {
  const dir = path.join(config.sitesRoot, projectId);
  try {
    await fs.access(dir);
  } catch (e) {
    return null;
  }
  const bdir = path.join(config.sitesRoot, ".backups", projectId);
  await fs.mkdir(bdir, { recursive: true });
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  const ts = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const name = `backup-${ts}.tar.gz`;
  const file = path.join(bdir, name);
  await execFileP("tar", ["-czf", file, "-C", dir, "."], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  // Чистим старые
  try {
    const files = await fs.readdir(bdir);
    const now = Date.now();
    for (const f of files) {
      if (!BACKUP_RE.test(f)) continue;
      const st = await fs.stat(path.join(bdir, f));
      if (now - st.mtimeMs > BACKUP_TTL_MS) await fs.unlink(path.join(bdir, f)).catch(() => {});
    }
  } catch (e) { /* ignore */ }
  const st = await fs.stat(file);
  return { name, size: st.size, createdAt: st.mtime };
}

async function backupCreate(req, res) {
  const found = await projectDirOf(req);
  if (!found) return res.status(404).json({ error: "проект не найден" });
  try {
    const backup = await makeBackup(found.project.id);
    if (!backup) return res.status(400).json({ error: "в проекте пока нет файлов — создайте файл и повторите" });
    res.json({ ok: true, backup });
  } catch (e) {
    res.status(500).json({ error: "не удалось создать бэкап: " + (e.message || "").slice(0, 200) });
  }
}

async function backupList(req, res) {
  const found = await projectDirOf(req);
  if (!found) return res.status(404).json({ error: "проект не найден" });
  const bdir = path.join(config.sitesRoot, ".backups", found.project.id);
  let items = [];
  try {
    const files = await fs.readdir(bdir);
    for (const f of files) {
      if (!BACKUP_RE.test(f)) continue;
      const st = await fs.stat(path.join(bdir, f));
      items.push({ name: f, size: st.size, createdAt: st.mtime });
    }
  } catch (e) { /* нет бэкапов */ }
  items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ ok: true, backups: items });
}

async function backupRestore(req, res) {
  const found = await projectDirOf(req);
  if (!found) return res.status(404).json({ error: "проект не найден" });
  const { project, dir } = found;
  const name = String(req.params.name || "");
  if (!BACKUP_RE.test(name)) return res.status(400).json({ error: "некорректное имя бэкапа" });

  const file = path.join(config.sitesRoot, ".backups", project.id, name);
  try {
    await fs.access(file);
  } catch (e) {
    return res.status(404).json({ error: "бэкап не найден" });
  }

  const tmp = path.join(config.sitesRoot, ".restore", project.id + "-" + Date.now());
  const old = dir + ".old-" + Date.now();
  try {
    await fs.mkdir(tmp, { recursive: true });
    await execFileP("tar", ["-xzf", file, "-C", tmp], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
    try { await fs.rename(dir, old); } catch (e) { /* папки может не быть */ }
    await fs.rename(tmp, dir);
    await fs.rm(old, { recursive: true, force: true }).catch(() => {});
  } catch (e) {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
    try { await fs.rename(old, dir); } catch (e2) { /* ignore */ }
    return res.status(500).json({ error: "не удалось восстановить: " + (e.message || "").slice(0, 200) });
  }

  // Если сайт опубликован — передеплой, чтобы изменения вступили в силу.
  let taskId = null;
  if (project.published) {
    taskId = await addJob("deploy", { projectId: project.id, source: "local", type: project.type }).catch(() => null);
    if (taskId) {
      await prisma.project.update({ where: { id: project.id }, data: { status: "deploying", lastError: null } });
    }
  }
  recordEvent(req, res, "project_restore", { projectId: project.id, backup: name });
  res.json({ ok: true, restored: name, task_id: taskId });
}

// Перевыпуск SSL: ставит задачу cron'у (certbot renew --force-renewal).
async function reissueSsl(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const r = await domainService.reissueSsl(project.id);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json({ ok: true, status: r.status, message: "Перевыпуск поставлен в очередь (до 1 минуты)" });
}

// ---------------------------------------------------------------------------
//  Тестовая копия сайта: <sitesRoot>/<projectId>-stage, доступна по /p/<id>-stage/.
//  «Создать» — снимок текущих файлов, «Опубликовать» — заменить live-версию
//  и (если сайт опубликован) передеплоить.
// ---------------------------------------------------------------------------
function stageDirOf(projectId) {
  return path.join(config.sitesRoot, projectId + "-stage");
}

async function stagingStatus(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, published: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const dir = stageDirOf(project.id);
  let exists = false, updatedAt = null;
  try {
    const st = await fs.stat(dir);
    exists = st.isDirectory();
    updatedAt = st.mtime;
  } catch (e) { /* нет копии */ }
  res.json({ ok: true, exists, updatedAt, url: exists ? "/p/" + project.id + "-stage/" : null });
}

async function stagingCreate(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const live = path.join(config.sitesRoot, project.id);
  const stage = stageDirOf(project.id);
  try {
    await fs.access(live);
  } catch (e) {
    return res.status(400).json({ error: "сайт ещё не задеплоен — тестовой копии не из чего делать" });
  }
  try {
    await fs.rm(stage, { recursive: true, force: true });
    await fs.cp(live, stage, { recursive: true });
    const st = await fs.stat(stage);
    res.json({ ok: true, url: "/p/" + project.id + "-stage/", updatedAt: st.mtime });
  } catch (e) {
    res.status(500).json({ error: "не удалось создать тестовую копию: " + (e.message || "").slice(0, 200) });
  }
}

async function stagingPromote(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const live = path.join(config.sitesRoot, project.id);
  const stage = stageDirOf(project.id);
  try {
    await fs.access(stage);
  } catch (e) {
    return res.status(400).json({ error: "тестовой копии нет — сначала создайте" });
  }
  const tmp = stageDirOf(project.id) + ".promote-" + Date.now();
  const old = live + ".old-" + Date.now();
  try {
    await makeBackup(project.id).catch(() => {});
    // Сначала копируем в tmp, потом атомарно меняем папки: при ошибке live цел.
    await fs.cp(stage, tmp, { recursive: true });
    try { await fs.rename(live, old); } catch (e) { /* live может отсутствовать */ }
    await fs.rename(tmp, live);
    await fs.rm(old, { recursive: true, force: true }).catch(() => {});
  } catch (e) {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
    try { await fs.rename(old, live); } catch (e2) { /* ignore */ }
    return res.status(500).json({ error: "не удалось опубликовать тестовую копию: " + (e.message || "").slice(0, 200) });
  }
  let taskId = null;
  if (project.published) {
    taskId = await addJob("deploy", { projectId: project.id, source: "local", type: project.type }).catch(() => null);
    if (taskId) {
      await prisma.project.update({ where: { id: project.id }, data: { status: "deploying", lastError: null } });
    }
  }
  recordEvent(req, res, "staging_promoted", { projectId: project.id });
  res.json({ ok: true, task_id: taskId, message: "Тестовая версия применена к проекту" });
}

// Использование диска проектом и лимит тарифа.
async function usage(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, name: true, type: true, domain: true, slug: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const plan = await effectivePlan(req.user.id);
  const bytes = await dirSize(path.join(config.sitesRoot, project.id));

  // Трафик за текущий месяц из посуточных JSON (traffic_report.py).
  const hosts = [];
  if (project.domain) hosts.push(String(project.domain).toLowerCase());
  if (project.slug) hosts.push(String(project.slug).toLowerCase() + ".neobrain.site");
  let trafficBytes = 0;
  try {
    const dir = path.join(config.sitesRoot, ".traffic", "daily");
    const month = new Date().toISOString().slice(0, 7);
    const files = (await fs.readdir(dir)).filter((f) => f.startsWith(month) && f.endsWith(".json"));
    for (const f of files) {
      const data = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      for (const h of hosts) trafficBytes += Number(data.hosts && data.hosts[h] || 0);
    }
  } catch (e) { /* нет данных — 0 */ }

  const limitBytes = plan.diskBytes;
  const trafficLimit = plan.trafficBytes;
  res.json({
    ok: true,
    bytes,
    limitBytes,
    percent: limitBytes ? Math.min(100, Math.round((bytes / limitBytes) * 100)) : 0,
    plan: plan.name,
    sitesLimit: plan.sites,
    trafficBytes,
    trafficLimitBytes: trafficLimit,
    trafficPercent: trafficLimit ? Math.min(100, Math.round((trafficBytes / trafficLimit) * 100)) : 0,
  });
}

// Безопасные авто-правки в тестовой копии: title/description/charset/viewport,
// canonical, alt, robots.txt, sitemap.xml. Живой сайт не трогаем — только stage.
async function applySafeFixes(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, name: true, slug: true, domain: true },
  });
  if (!project) return res.status(404).json({ error: "проект не найден" });
  const live = path.join(config.sitesRoot, project.id);
  const stage = stageDirOf(project.id);
  try { await fs.access(live); } catch (e) { return res.status(400).json({ error: "сайт ещё не задеплоен" }); }

  // Для безопасных правок всегда берём актуальную live-версию: старый stage
  // мог остаться от предыдущих экспериментов.
  await fs.rm(stage, { recursive: true, force: true });
  await fs.cp(live, stage, { recursive: true });

  const host = project.domain || (project.slug ? project.slug + ".neobrain.site" : null);
  const siteUrl = host ? `https://${host}/` : "";
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const changes = [];

  function patchHtml(html) {
    let out = html;
    if (!/<html[^>]*\blang=/i.test(out)) {
      const before = out;
      out = out.replace(/<html\b/i, '<html lang="ru"');
      if (out !== before) changes.push("lang=ru");
    }
    if (!/<head[^>]*>/i.test(out)) {
      out = out.replace(/<html[^>]*>/i, (m) => m + "\n<head></head>");
    }
    const add = (label, re, snippet) => {
      if (re.test(out)) return;
      const before = out;
      out = out.replace(/<\/head>/i, `  ${snippet}\n</head>`);
      if (out !== before) changes.push(label);
    };
    add("meta charset", /<meta[^>]+charset=/i, '<meta charset="utf-8">');
    add("meta viewport", /<meta[^>]+name=["']viewport["']/i, '<meta name="viewport" content="width=device-width, initial-scale=1">');
    add("title", /<title[^>]*>[\s\S]*?<\/title>/i, `<title>${esc(project.name || "Сайт")}</title>`);
    add("meta description", /<meta[^>]+name=["']description["']/i, `<meta name="description" content="${esc(project.name || "Сайт")} — официальный сайт.">`);
    if (siteUrl) add("canonical", /<link[^>]+rel=["']canonical["']/i, `<link rel="canonical" href="${esc(siteUrl)}">`);
    if (/<img\b(?![^>]*\balt=)/i.test(out)) {
      const before = out;
      out = out.replace(/<img\b(?![^>]*\balt=)/gi, '<img alt=""');
      if (out !== before) changes.push("alt у изображений");
    }
    return out;
  }

  const indexPath = path.join(stage, "index.html");
  const oldHtml = await fs.readFile(indexPath, "utf8").catch(() => null);
  if (oldHtml == null) return res.status(400).json({ error: "в проекте нет index.html" });
  const newHtml = patchHtml(oldHtml);
  if (newHtml !== oldHtml) await fs.writeFile(indexPath, newHtml, "utf8");

  const robotsPath = path.join(stage, "robots.txt");
  try { await fs.access(robotsPath); } catch (e) {
    await fs.writeFile(robotsPath, `User-agent: *\nAllow: /\n${siteUrl ? "Sitemap: " + siteUrl + "sitemap.xml\n" : ""}`, "utf8");
    changes.push("robots.txt");
  }
  const sitemapPath = path.join(stage, "sitemap.xml");
  try { await fs.access(sitemapPath); } catch (e) {
    await fs.writeFile(sitemapPath, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${siteUrl ? `<url><loc>${esc(siteUrl)}</loc></url>` : ""}</urlset>\n`, "utf8");
    changes.push("sitemap.xml");
  }

  let diff = "";
  try {
    const tmp = path.join("/tmp", "care-" + project.id + "-" + Date.now() + ".html");
    await fs.writeFile(tmp, oldHtml, "utf8");
    const r = await execFileP("diff", ["-u", tmp, indexPath], { timeout: 5000, maxBuffer: 1024 * 1024 }).catch((e) => e);
    diff = String((r && (r.stdout || (r.output && r.output[1]))) || "").slice(0, 12000);
    await fs.unlink(tmp).catch(() => {});
  } catch (e) { /* diff не критичен */ }

  res.json({ ok: true, changes, diff, url: "/p/" + project.id + "-stage/" });
}

// Проверка домена: DNS A-запись, указывает ли на наш сервер, отвечает ли HTTPS.
// Мягкая: всегда 200 + понятные поля, чтобы UI показал статус без падений.
async function domainStatus(req, res) {
  const project = await prisma.project.findFirst({
    where: { id: req.params.id, ownerId: req.projectOwnerId },
    select: { id: true, domain: true, slug: true },
  });
  if (!project) return res.status(404).json({ ok: false, error: "проект не найден" });

  const host = project.domain || (project.slug ? project.slug + ".neobrain.site" : null);
  if (!host) return res.json({ ok: true, host: null, dnsOk: false, error: "домен не задан" });

  const expectedIp = process.env.SERVER_IP || domainService.SERVER_IP || null;
  let ips = [];
  let dnsError = null;
  try {
    ips = await dns.resolve4(host);
  } catch (e) {
    dnsError = e.code || e.message;
  }

  let httpsOk = false, httpsStatus = 0, sslOk = false, sslError = null;
  try {
    const r = await fetchPublic("https://" + host + "/", { timeoutMs: 8000, redirects: 3 });
    httpsStatus = r.status;
    httpsOk = r.status > 0 && r.status < 500;
    sslOk = true;
    try { if (r.body) await r.body.cancel(); } catch (e) { /* ignore */ }
  } catch (e) {
    sslError = (e.cause && e.cause.code) || e.code || e.message;
  }

  res.json({
    ok: true,
    host,
    expectedIp,
    ips,
    dnsOk: ips.length > 0,
    pointsToUs: expectedIp ? ips.includes(expectedIp) : null,
    dnsError,
    httpsOk,
    httpsStatus,
    sslOk,
    sslError,
  });
}

module.exports = {
  exportZip,
  exportGit,
  getMetrics,
  getVisits,
  getDeploys, list, create, deploy, createSchema, deployZip, deployLocal, importZip, uploadZip, status, remove, rollback, listMemory, deleteMemory, getDomain, setDomain, domainStatus, reissueSsl, stagingStatus, stagingCreate, stagingPromote, usage, applySafeFixes,
  backupCreate, backupList, backupRestore,
  publish, unpublish, versions, restoreVersion, diffProject, revertProject, visualCheck, visualImage };
