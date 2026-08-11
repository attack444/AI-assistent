// =============================================================================
//  WORKER: слушает очереди Redis и выполняет тяжёлые задачи в фоне.
//  API кладёт задачу и сразу отдаёт task_id; результат воркер пишет в
//  returnvalue задачи (его читает /api/tasks/:queue/:id) и/или в БД.
//
//  Очереди: seo-audit, game-release, deploy.
// =============================================================================
const { Worker } = require("bullmq");
const IORedis = require("ioredis");
const { PrismaClient } = require("@prisma/client");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const path = require("path");
const os = require("os");

const prisma = new PrismaClient();
const connection = new IORedis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
});
const GATEWAY = process.env.LLM_GATEWAY_URL || "http://127.0.0.1:8090";
const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";

// ---------------------------------------------------------------------------
//  1) SEO-АУДИТ: качаем каждый URL, вытаскиваем базовые SEO-сигналы.
//     (Парсинг регуляркой — упрощённо и наглядно; для прода взять cheerio.)
// ---------------------------------------------------------------------------
function extractSeo(html) {
  const pick = (re) => (html.match(re)?.[1] || "").trim().slice(0, 300);
  const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const description = pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const h1 = pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const canonical = pick(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
  const issues = [];
  if (!title) issues.push("нет <title>");
  else if (title.length > 60) issues.push("title длиннее 60 символов");
  if (!description) issues.push("нет meta description");
  else if (description.length > 160) issues.push("description длиннее 160 символов");
  if (!h1) issues.push("нет <h1>");
  if (!/<meta[^>]+charset=/i.test(html)) issues.push("нет meta charset");
  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) issues.push("нет viewport");
  if (!canonical) issues.push("нет canonical (рекомендуется)");
  return { title, description, h1, canonical, issues };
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
//  3) ДЕПЛОЙ ПРОЕКТА: git clone --depth 1 публичного https-репозитория,
//     поиск готовой статики (index.html в корне/public/dist/build) и
//     публикация в SITES_ROOT/<projectId> — web отдаёт её по /p/<projectId>/.
//     MVP сознательно НЕ выполняет npm install/build из чужого репозитория
//     (RCE-риск на неизолированном воркере) — только готовая статика.
// ---------------------------------------------------------------------------
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout: 120_000, maxBuffer: 10 * 1024 * 1024, ...opts },
      (err, stdout, stderr) => {
        if (err) return reject(new Error((stderr || err.message || "").toString().slice(0, 500)));
        resolve(stdout);
      }
    );
  });
}

// Разрешаем только https:// — блокирует file:// (чтение локальных файлов
// воркера) и ssh:// (нет ключей, но и не даём пытаться).
function isSafeRepoUrl(repoUrl) {
  try {
    return new URL(repoUrl).protocol === "https:";
  } catch {
    return false;
  }
}

async function findSiteRoot(dir) {
  for (const sub of ["", "public", "dist", "build"]) {
    const candidate = sub ? path.join(dir, sub) : dir;
    try {
      await fs.access(path.join(candidate, "index.html"));
      return candidate;
    } catch {
      /* пробуем следующую папку */
    }
  }
  return null;
}

async function setProjectStatus(projectId, data) {
  await prisma.project.update({ where: { id: projectId }, data }).catch((err) => {
    console.error("[deploy] не удалось обновить статус проекта", projectId, err.message);
  });
}

new Worker(
  "deploy",
  async (job) => {
    const { projectId, repoUrl } = job.data;

    if (!repoUrl || !isSafeRepoUrl(repoUrl)) {
      const lastError = !repoUrl
        ? "у проекта не указан repoUrl — нечего клонировать"
        : "поддерживаются только https:// git-репозитории";
      await setProjectStatus(projectId, { status: "error", lastError });
      throw new Error(lastError);
    }

    await job.updateProgress(10);
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "deploy-"));
    try {
      await run("git", ["clone", "--depth", "1", "--single-branch", repoUrl, tmpDir]);
      await job.updateProgress(50);

      const siteRoot = await findSiteRoot(tmpDir);
      if (!siteRoot) {
        throw new Error(
          "в репозитории не найден index.html (корень, public/, dist/ или build/) — " +
            "MVP публикует только готовую статику, автосборка (npm run build) пока не поддерживается"
        );
      }

      const destDir = path.join(SITES_ROOT, projectId);
      await fs.rm(destDir, { recursive: true, force: true });
      await fs.mkdir(SITES_ROOT, { recursive: true });
      await fs.cp(siteRoot, destDir, { recursive: true });
      await job.updateProgress(90);

      const deployUrl = `/p/${projectId}/`;
      await setProjectStatus(projectId, {
        status: "live",
        deployUrl,
        lastDeployedAt: new Date(),
        lastError: null,
      });
      await job.updateProgress(100);
      return { deployed: true, projectId, repoUrl, deployUrl };
    } catch (err) {
      await setProjectStatus(projectId, { status: "error", lastError: String(err.message || err).slice(0, 500) });
      throw err;
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  },
  { connection, concurrency: 1 }
).on("failed", (job, err) => console.error("[deploy] упала", job?.id, err.message));

console.log("[worker] запущен, слушаю очереди: seo-audit, game-release, deploy");

// Вспомогательная функция обращения к LLM-gateway (если задаче нужна модель).
async function callGateway(taskType, messages) {
  const resp = await fetch(`${GATEWAY}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ taskType, messages }),
  });
  return resp.json();
}
module.exports = { extractSeo, auditOne, callGateway };
