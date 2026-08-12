// =============================================================================
//  WORKER: слушает очереди Redis и выполняет тяжёлые задачи в фоне.
//  API кладёт задачу и сразу отдаёт task_id; результат воркер пишет в
//  returnvalue задачи (его читает /api/tasks/:queue/:id) и/или в БД.
//
//  Очереди: seo-audit, game-release, deploy.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { execFile } = require("child_process");
const { Worker } = require("bullmq");
const IORedis = require("ioredis");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();
const connection = new IORedis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
});

// Тот же корень, что и у web-сервиса (config.sitesRoot) — общий volume в Docker,
// чтобы IDE (web) сразу видело файлы, которые синхронизировал деплой (worker).
const SITES_ROOT = process.env.SITES_ROOT || path.join(__dirname, "..", "data", "sites");

// ---------------------------------------------------------------------------
//  1) SEO-АУДИТ: качаем каждый URL, вытаскиваем базовые SEO-сигналы.
//     (Парсинг регуляркой — упрощённо и наглядно; для прода взять cheerio.)
// ---------------------------------------------------------------------------
function extractSeo(html) {
  const pick = (re) => (html.match(re)?.[1] || "").trim().slice(0, 300);
  const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const description = pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const h1 = pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const issues = [];
  if (!title) issues.push("нет <title>");
  else if (title.length > 60) issues.push("title длиннее 60 символов");
  if (!description) issues.push("нет meta description");
  else if (description.length > 160) issues.push("description длиннее 160 символов");
  if (!h1) issues.push("нет <h1>");
  return { title, description, h1, issues };
}

async function auditOne(url) {
  const t0 = Date.now();
  try {
    const resp = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000) });
    const html = await resp.text();
    const seo = extractSeo(html);
    return { url, status: resp.status, ms: Date.now() - t0, ...seo, ok: resp.ok };
  } catch (err) {
    return { url, status: 0, ms: Date.now() - t0, ok: false, error: err.message, issues: ["страница недоступна"] };
  }
}

new Worker(
  "seo-audit",
  async (job) => {
    const { urls } = job.data;
    const results = [];
    for (let i = 0; i < urls.length; i++) {
      results.push(await auditOne(urls[i]));
      await job.updateProgress(Math.round(((i + 1) / urls.length) * 100)); // прогресс для UI
    }
    const summary = {
      total: results.length,
      withIssues: results.filter((r) => r.issues && r.issues.length).length,
    };
    return { summary, results }; // попадёт в returnvalue задачи
  },
  { connection, concurrency: 2 }
).on("failed", (job, err) => console.error("[seo-audit] упала", job?.id, err.message));

// ---------------------------------------------------------------------------
//  2) ПУБЛИКАЦИЯ РЕЛИЗА ИГРЫ: помечаем запись опубликованной.
//     (Здесь же можно инвалидировать кэш страниц, слать уведомления и т.п.)
// ---------------------------------------------------------------------------
new Worker(
  "game-release",
  async (job) => {
    const { releaseId } = job.data;
    const rel = await prisma.gameRelease.update({
      where: { id: releaseId },
      data: { published: true, publishedAt: new Date() },
    });
    return { published: true, id: rel.id, slug: rel.gameSlug, title: rel.title };
  },
  { connection, concurrency: 4 }
).on("failed", (job, err) => console.error("[game-release] упала", job?.id, err.message));

// ---------------------------------------------------------------------------
//  3) ДЕПЛОЙ ПРОЕКТА: git clone/pull в SITES_ROOT/<projectId> — та же папка,
//     которую читает/пишет IDE (см. projectFilesController.js в web-сервисе).
//
//     Сборка Docker-образа и запуск сайта клиента НЕ выполняются здесь
//     автоматически: это исполнение чужого кода на хосте воркера, и без
//     песочницы (отдельная сеть, лимиты CPU/RAM — см. бизнес-документацию
//     по sandboxed-деплою) это небезопасно. Возвращаем честный статус вместо
//     фейкового "deployed: true".
// ---------------------------------------------------------------------------
function git(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr?.toString().trim() || err.message));
      resolve(stdout);
    });
  });
}

async function isGitRepo(dir) {
  try {
    const stat = await fs.stat(path.join(dir, ".git"));
    return stat.isDirectory();
  } catch {
    return false;
  }
}

// Клонирует репозиторий (первый деплой) или подтягивает изменения (повторный).
async function syncRepo(projectId, repoUrl) {
  const dir = path.join(SITES_ROOT, projectId);
  await fs.mkdir(SITES_ROOT, { recursive: true });

  if (await isGitRepo(dir)) {
    await git(["fetch", "--depth", "1", "origin"], dir);
    await git(["reset", "--hard", "origin/HEAD"], dir);
    return { action: "pulled", dir };
  }

  await fs.rm(dir, { recursive: true, force: true }); // на случай пустой/битой папки
  await git(["clone", "--depth", "1", repoUrl, dir], SITES_ROOT);
  return { action: "cloned", dir };
}

new Worker(
  "deploy",
  async (job) => {
    const { projectId, repoUrl } = job.data;
    if (!repoUrl) {
      return {
        deployed: false,
        projectId,
        error: "у проекта не указан repoUrl — нечего синхронизировать",
      };
    }

    await job.updateProgress(10);
    const sync = await syncRepo(projectId, repoUrl);
    await job.updateProgress(80);

    const result = {
      deployed: false, // код синхронизирован, но НЕ собран/запущен — см. note
      projectId,
      repoUrl,
      sync,
      note:
        "Код синхронизирован в " +
        sync.dir +
        ". Автосборка Docker-образа и запуск сайта пока не включены — " +
        "нужен sandboxed-раннер (изолированная сеть, лимиты CPU/RAM).",
    };
    await job.updateProgress(100);
    return result;
  },
  { connection, concurrency: 1 }
).on("failed", (job, err) => console.error("[deploy] упала", job?.id, err.message));

console.log("[worker] запущен, слушаю очереди: seo-audit, game-release, deploy");

module.exports = { extractSeo, auditOne, syncRepo };
