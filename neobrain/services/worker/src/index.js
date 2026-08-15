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
const codeValidator = require("./codeValidator");

const prisma = new PrismaClient();
const connection = new IORedis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
});
const GATEWAY = process.env.LLM_GATEWAY_URL || "http://127.0.0.1:8090";
const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";

// --- Песочница для сайтов клиентов (см. neobrain/DEPLOY_SANDBOX.md) --------
// "container" (прод, docker-compose уже так настроен) — каждый сайт живёт в
// своём nginx:alpine с жёсткими лимитами и без доступа к БД/хосту.
// "static" (по умолчанию для локального запуска без Docker-in-Docker) —
// старое поведение: web раздаёт файлы напрямую (см. app.js/DEPLOY_SANDBOX_MODE).
const SANDBOX_MODE = process.env.DEPLOY_SANDBOX_MODE || "static";
// Путь на ХОСТЕ (не в контейнере worker!), совпадающий с bind-mount'ом,
// который worker/web примонтировали к себе как SITES_ROOT — нужен буквально,
// потому что демон Docker интерпретирует `-v` относительно хоста, а не
// относительно файловой системы вызывающего контейнера (Docker-out-of-Docker).
const DEPLOY_SITES_HOST_DIR = process.env.DEPLOY_SITES_HOST_DIR || SITES_ROOT;
const SANDBOX_NETWORK = process.env.SANDBOX_NETWORK || "neobrain_sandbox";
const SITE_MEMORY_LIMIT = process.env.SITE_MEMORY_LIMIT || "200m";
const SITE_CPU_LIMIT = process.env.SITE_CPU_LIMIT || "0.1";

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

// Водяной знак — рекламная плашка ИИ-платформы на каждом опубликованном
// сайте (см. запрос клиента "Поделиться созданным сайтом"). Инлайновые
// стили: сайт клиента может определять любой CSS, поэтому не полагаемся на
// внешний файл — просто фиксированный блок в правом нижнем углу.
const WATERMARK_HTML = `
<!-- neobrain-watermark: добавлено автоматически при деплое (services/worker) -->
<a href="https://neobrain.site/neobrain/uslugi?utm_source=watermark&utm_medium=deployed_site" target="_blank" rel="noopener"
   style="position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:8px;
          background:#111827;color:#fff;padding:10px 14px;border-radius:999px;
          font:14px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;
          text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.28);">
  <span style="font-size:17px;line-height:1;">🧠</span>
  <span>Этот сайт создан ИИ на <b>Neobrain.site</b> за 30 секунд.<br>Попробовать бесплатно →</span>
</a>
`;

// Проставляет водяной знак в КАЖДЫЙ .html-файл сайта (не только index.html —
// у сайта может быть несколько страниц), перед закрывающим </body>.
async function injectWatermark(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await injectWatermark(full);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
      let html = await fs.readFile(full, "utf8").catch(() => null);
      if (html == null || html.includes("neobrain-watermark")) continue;
      html = /<\/body>/i.test(html)
        ? html.replace(/<\/body>/i, `${WATERMARK_HTML}\n</body>`)
        : html + WATERMARK_HTML;
      await fs.writeFile(full, html, "utf8");
    }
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

// Поднимает сайт клиента в ИЗОЛИРОВАННОМ Docker-контейнере:
//  - своя сеть neobrain_sandbox (internal, без БД/redis/интернета — см.
//    docker-compose.yml), а не общая сеть остального стека;
//  - жёсткие лимиты 200MB RAM / 10% CPU (не общие для VPS, а НА КОНТЕЙНЕР);
//  - read-only ФС, все Linux-capabilities сброшены, no-new-privileges,
//    лимит процессов — статике не нужно ничего из этого;
//  - файлы монтируются :ro — nginx физически не может их изменить.
async function launchSandboxContainer(projectId) {
  const containerName = `site-${projectId}`;
  const hostSiteDir = path.posix.join(DEPLOY_SITES_HOST_DIR, projectId);

  // Редеплой = убираем прежний контейнер этого проекта и поднимаем заново.
  await run("docker", ["rm", "-f", containerName]).catch(() => {});

  await run("docker", [
    "run",
    "-d",
    "--name",
    containerName,
    "--network",
    SANDBOX_NETWORK,
    "--memory",
    SITE_MEMORY_LIMIT,
    "--memory-swap",
    SITE_MEMORY_LIMIT, // = memory, иначе контейнер обойдёт лимит через swap
    "--cpus",
    SITE_CPU_LIMIT,
    "--pids-limit",
    "64",
    "--read-only",
    "--tmpfs",
    "/var/cache/nginx:size=32m",
    "--tmpfs",
    "/var/run:size=8m",
    "--tmpfs",
    "/tmp:size=16m",
    "--cap-drop",
    "ALL",
    "--cap-add",
    "CHOWN",
    "--cap-add",
    "SETGID",
    "--cap-add",
    "SETUID",
    "--security-opt",
    "no-new-privileges",
    "--restart",
    "unless-stopped",
    "--label",
    "neobrain.sandbox=1",
    "--label",
    `neobrain.projectId=${projectId}`,
    "-v",
    `${hostSiteDir}:/usr/share/nginx/html:ro`,
    "nginx:alpine",
  ]);
  return containerName;
}

// Перед тем как сайт уедет в изолированный Sandbox-контейнер — базовый
// линтинг каждого JS/HTML/CSS файла (см. codeValidator.js). Если файл
// невалиден, до 3 раз просим LLM-gateway исправить ("В коде ошибка [...],
// исправь её"); если так и не починили — деплой считается неуспешным и
// Sandbox-контейнер НЕ запускается (см. вызов в самом деплой-job'е).
async function walkFiles(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

async function validateSiteFiles(destDir) {
  const askAi = async (prompt) => {
    const r = await callGateway("code-fix", [
      { role: "system", content: "Ты опытный веб-разработчик. В ответ пришли ТОЛЬКО код целиком, без пояснений и markdown-обрамления." },
      { role: "user", content: prompt },
    ]);
    if (!r || r.ok === false) throw new Error((r && r.error) || "LLM-gateway недоступен");
    return r.text || "";
  };

  const files = await walkFiles(destDir);
  const fixedFiles = [];
  const failedFiles = [];
  for (const file of files) {
    if (!codeValidator.isLintable(file)) continue;
    const content = await fs.readFile(file, "utf8").catch(() => null);
    if (content == null) continue;
    const result = await codeValidator.validateAndFix(file, content, askAi, 3);
    if (!result.ok) {
      failedFiles.push({ file: path.relative(destDir, file), error: result.error, attempts: result.attempts });
      continue;
    }
    if (result.attempts > 0) {
      await fs.writeFile(file, result.content, "utf8");
      fixedFiles.push({ file: path.relative(destDir, file), attempts: result.attempts });
    }
  }
  return { ok: failedFiles.length === 0, fixedFiles, failedFiles };
}

new Worker(
  "deploy",
  async (job) => {
    // zipStagingDir — сайт уже загружен и распакован веб-сервисом (см.
    // projectController.deployZip): пропускаем git-клон, но дальше — тот же
    // самый пайплайн (watermark, code_validator, песочница), что и для
    // git-репозиториев, чтобы оба способа деплоя были одинаково безопасны.
    const { projectId, repoUrl, zipStagingDir } = job.data;

    if (!zipStagingDir && (!repoUrl || !isSafeRepoUrl(repoUrl))) {
      const lastError = !repoUrl
        ? "у проекта не указан repoUrl — нечего клонировать"
        : "поддерживаются только https:// git-репозитории";
      await setProjectStatus(projectId, { status: "error", lastError });
      throw new Error(lastError);
    }

    await job.updateProgress(10);
    const tmpDir = zipStagingDir ? null : await fs.mkdtemp(path.join(os.tmpdir(), "deploy-"));
    const sourceDir = zipStagingDir || tmpDir;
    try {
      if (!zipStagingDir) {
        await run("git", ["clone", "--depth", "1", "--single-branch", repoUrl, tmpDir]);
      }
      await job.updateProgress(50);

      const siteRoot = await findSiteRoot(sourceDir);
      if (!siteRoot) {
        throw new Error(
          `в ${zipStagingDir ? "архиве" : "репозитории"} не найден index.html (корень, public/, dist/ или build/) — ` +
            "MVP публикует только готовую статику, автосборка (npm run build) пока не поддерживается"
        );
      }

      const destDir = path.join(SITES_ROOT, projectId);
      await fs.rm(destDir, { recursive: true, force: true });
      await fs.mkdir(SITES_ROOT, { recursive: true });
      await fs.cp(siteRoot, destDir, { recursive: true });
      // nginx в Sandbox-контейнере работает под uid/gid 101 (пользователь nginx),
      // поэтому каталог сайта должен быть читаем для 'other' — иначе nginx отдаёт 403.
      // a+rX: read для всех, execute — только для каталогов (файлы не делаем исполняемыми).
      await run("chmod", ["-R", "a+rX", destDir]);
      // Стейджинг из zip больше не нужен сразу после копирования — чистим здесь
      // (а не только в finally), чтобы повторные попытки (BullMQ attempts=3)
      // при сбое ПОСЛЕ этого шага не путались с уже удалённой папкой раньше времени.
      if (zipStagingDir) await fs.rm(zipStagingDir, { recursive: true, force: true }).catch(() => {});
      await injectWatermark(destDir);
      await job.updateProgress(65);

      const validation = await validateSiteFiles(destDir);
      await job.updateProgress(80);
      if (!validation.ok) {
        const details = validation.failedFiles
          .map((f) => `${f.file}: ${f.error} (после ${f.attempts} попыт. исправления ИИ)`)
          .join("; ");
        throw new Error(`code_validator: сайт НЕ задеплоен — критическая ошибка в файлах: ${details}`);
      }

      let containerName = null;
      if (SANDBOX_MODE === "container") {
        containerName = await launchSandboxContainer(projectId);
      }
      await job.updateProgress(90);

      const deployUrl = `/p/${projectId}/`;
      await setProjectStatus(projectId, {
        status: "live",
        deployUrl,
        lastDeployedAt: new Date(),
        lastError: null,
      });
      await job.updateProgress(100);
      return {
        deployed: true, projectId, repoUrl, deployUrl, sandboxMode: SANDBOX_MODE, containerName,
        codeValidator: validation.fixedFiles,
      };
    } catch (err) {
      await setProjectStatus(projectId, { status: "error", lastError: String(err.message || err).slice(0, 500) });
      throw err;
    } finally {
      if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      // Страховка на случай падения ДО раннего cleanup выше (напр. index.html
      // не нашли) — иначе стейджинг-папки от неудачных zip-деплоев копились бы
      // на диске навсегда. fs.rm с force:true безопасно вызывать повторно.
      if (zipStagingDir) await fs.rm(zipStagingDir, { recursive: true, force: true }).catch(() => {});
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
module.exports = {
  extractSeo,
  auditOne,
  callGateway,
  isSafeRepoUrl,
  findSiteRoot,
  launchSandboxContainer,
  injectWatermark,
  validateSiteFiles,
};
