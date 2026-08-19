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

// --- Автосборка из репозитория (изолированный build-контейнер) -------------
// Если в клоне/архиве нет готовой статики (index.html), но есть package.json
// с build-скриптом — собираем в отдельном docker-контейнере node:alpine:
// интернет только наружу (NAT), без сетей стека, cap-drop ALL, read-only ФС.
// Так произвольный package.json (RCE-риск) изолирован от хоста/БД/Redis.
const BUILD_IMAGE = process.env.BUILD_IMAGE || "node:22-alpine";
const BUILD_MEMORY_LIMIT = process.env.BUILD_MEMORY_LIMIT || "1024m";
const BUILD_CPU_LIMIT = process.env.BUILD_CPU_LIMIT || "1";
const BUILD_TIMEOUT_MS = Number(process.env.BUILD_TIMEOUT_MS || 600_000);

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

// Есть ли build-скрипт в package.json (значит, проект нужно собрать)?
async function hasBuildScript(dir) {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8"));
    return Boolean(pkg && pkg.scripts && typeof pkg.scripts.build === "string" && pkg.scripts.build.trim());
  } catch {
    return false;
  }
}

// Сборка проекта в ИЗОЛИРОВАННОМ контейнере (node:alpine):
//  - read-only ФС + tmpfs для кэша npm; каталог проекта монтируется в /build
//    (rw) — туда npm пишет node_modules, туда же build-скрипт кладёт dist/;
//  - сеть по умолчанию (NAT → интернет для npm registry), НЕ сети стека —
//    контейнер физически не достанет до БД/Redis/внутренних сервисов;
//  - cap-drop ALL, no-new-privileges, лимиты памяти/CPU/процессов, таймаут.
//
// ВАЖНО про Docker-out-of-Docker: sourceDir здесь — путь ВНУТРИ контейнера воркера
// (базируется на SITES_ROOT=/data/sites), а демон Docker интерпретирует `-v`
// относительно ХОСТА, где каталог лежит по DEPLOY_SITES_HOST_DIR
// (/opt/neobrain/deployed-sites). Без пересчёта docker молча создаёт на хосте
// пустую папку и монтирует её в /build → npm: ENOENT /build/package.json.
// Тот же приём, что в launchSandboxContainer (DEPLOY_SITES_HOST_DIR).
// Возвращает путь, который поймёт docker daemon на хосте.
function toHostPath(p) {
  const rel = path.relative(SITES_ROOT, p);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
    return path.join(DEPLOY_SITES_HOST_DIR, rel);
  }
  return p; // вне SITES_ROOT — оставляем как есть
}

async function buildInSandbox(sourceDir) {
  const opts = [
    "run", "--rm",
    "--memory", BUILD_MEMORY_LIMIT,
    "--memory-swap", BUILD_MEMORY_LIMIT,
    "--cpus", BUILD_CPU_LIMIT,
    "--pids-limit", "256",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--read-only",
    "--tmpfs", "/root/.npm:size=128m",
    "--tmpfs", "/tmp:size=256m",
    "-v", `${toHostPath(sourceDir)}:/build`,
    "-w", "/build",
    BUILD_IMAGE,
    "sh", "-lc",
    "npm ci --no-audit --no-fund --loglevel=error 2>/dev/null || npm install --no-audit --no-fund --loglevel=error && npm run build --loglevel=error",
  ];
  await run("docker", opts, { timeout: BUILD_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 });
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

// Пост-проверка на плейсхолдеры/заглушки. Когда модель «не вписалась» в лимит
// токенов, она иногда вместо полного CSS/JS подставляет «...»,
// «/* ... компактно ... */», «остальное аналогично» — синтаксически такой файл
// валиден, линтер его не поймает, но сайт выходит сломанным (так сломались
// демо-сайты фитнеса и пекарни). Поэтому сканируем КОД на маркеры пропусков.
function hasPlaceholder(filename, content) {
  if (!content) return false;
  // CSS: многоточие в принципе недопустимо синтаксически (в отличие от JS spread) — всегда заглушка.
  if (/\.css$/i.test(filename) && /\.{3,}|…/.test(content)) return true;
  // Блок-комментарий с многоточием: /* ... */, /* ... компактно ... */ (JS/CSS).
  if (/\/\*[^*]*(?:\.{3,}|…)/.test(content)) return true;
  // Строчный комментарий-заглушка: // ... (JS).
  if (/\/\/\s*(?:\.{3,}|…)/.test(content)) return true;
  // HTML-комментарий-заглушка: <!-- ... -->.
  if (/<!--\s*(?:\.{3,}|…)/.test(content)) return true;
  // Слова-маркеры заглушек/пропусков (только сильные, чтобы не ловить прозу).
  if (/(?:остальн[а-я]*\s+аналогичн[а-я]*|здесь\s+будет|вставьт[а-я]*|допишит[а-я]*|заглушк[а-я]*|placeholder|lorem\s+ipsum)/i.test(content)) return true;
  return false;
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
    const rel = path.relative(destDir, file);
    let content = await fs.readFile(file, "utf8").catch(() => null);
    if (content == null) continue;

    // 1) Плейсхолдеры/заглушки (модель «сэкономила» токены). Линтер их не
    //    видит, поэтому чиним отдельно: до 3 попыток ИИ, пока маркеры не исчезнут.
    let placeholderAttempts = 0;
    if (hasPlaceholder(file, content)) {
      console.warn(`[deploy] ${rel}: найдены плейсхолдеры — прошу ИИ переписать файл целиком`);
      while (placeholderAttempts < 3 && hasPlaceholder(file, content)) {
        placeholderAttempts += 1;
        const fixPrompt =
          `Файл «${rel}» сайта содержит плейсхолдеры/заглушки: многоточия «...», комментарии-пропуски ` +
          `(например «/* ... */», «// ...», «<!-- ... -->»), фразы «остальное аналогично», «здесь будет», ` +
          `«вставьте/допишите», lorem ipsum, TODO. Это НЕ «сокращение для краткости», а брак: сайт с такими ` +
          `файлами не будет задеплоен. Перепиши файл ПОЛНОСТЬЮ: разверни каждую заглушку в реальный рабочий ` +
          `код (все секции, все стили, все функции целиком), БЕЗ «...», БЕЗ многоточий в коде и БЕЗ ` +
          `комментариев-заглушек. Верни ТОЛЬКО полный код файла без пояснений и markdown-обрамления.`;
        try {
          const fixed = await askAi(fixPrompt);
          if (fixed) content = fixed;
        } catch { /* gateway недоступен — ещё одна попытка; в конце уйдём в failedFiles */ }
      }
      if (hasPlaceholder(file, content)) {
        failedFiles.push({
          file: rel,
          error: "в файле остались плейсхолдеры/заглушки (…, /* … */, «остальное аналогично» и т.п.)",
          attempts: placeholderAttempts,
        });
        continue;
      }
      await fs.writeFile(file, content, "utf8");
      fixedFiles.push({ file: rel, attempts: placeholderAttempts });
    }

    // 2) Штатный линтинг (синтаксис JS/HTML/CSS) с до-3 ИИ-исправлениями.
    const result = await codeValidator.validateAndFix(file, content, askAi, 3);
    if (!result.ok) {
      failedFiles.push({ file: rel, error: result.error, attempts: result.attempts });
      continue;
    }
    if (result.attempts > 0) {
      await fs.writeFile(file, result.content, "utf8");
      fixedFiles.push({ file: rel, attempts: result.attempts });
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
    const { projectId, repoUrl, zipStagingDir, source, action } = job.data;
    const isLocal = source === "local";

    // Удаление проекта (кнопка «Удалить» на странице «Мои сайты»): web уже
    // удалил запись в БД и папку SITES_ROOT/<id>, здесь только снимаем
    // изолированный Sandbox-контейнер site-<projectId> — у web-контейнера нет
    // docker.sock, поэтому снятие контейнера делегировано воркеру.
    if (action === "delete") {
      await run("docker", ["rm", "-f", `site-${projectId}`]).catch(() => {});
      return { deleted: true, projectId };
    }

    if (!isLocal && !zipStagingDir && (!repoUrl || !isSafeRepoUrl(repoUrl))) {
      const lastError = !repoUrl
        ? "у проекта не указан repoUrl — нечего клонировать"
        : "поддерживаются только https:// git-репозитории";
      await setProjectStatus(projectId, { status: "error", lastError });
      throw new Error(lastError);
    }

    await job.updateProgress(10);
    // Клонируем репозиторий в .build-tmp ВНУТРИ SITES_ROOT: этот каталог
    // смонтирован в воркер и виден на ХОСТЕ по тому же пути (Docker-out-of-
    // Docker), поэтому build-контейнер может смонтировать его как /build.
    let tmpDir = null;
    if (!isLocal && !zipStagingDir) {
      await fs.mkdir(path.join(SITES_ROOT, ".build-tmp"), { recursive: true });
      tmpDir = await fs.mkdtemp(path.join(SITES_ROOT, ".build-tmp", "deploy-"));
    }
    // source:"local" — папка проекта уже на месте (файлы пишут web/чат напрямую
    // в SITES_ROOT/<projectId>, см. projectFilesController): не клонируем,
    // а прогоняем тот же пайплайн (watermark, code_validator, песочница) in-place.
    const sourceDir = isLocal ? path.join(SITES_ROOT, projectId) : zipStagingDir || tmpDir;
    try {
      if (!isLocal && !zipStagingDir) {
        await run("git", ["clone", "--depth", "1", "--single-branch", repoUrl, tmpDir]);
      }
      await job.updateProgress(50);

      // Сначала ищем готовую статику (корень/public/dist/build). Если её нет
      // и это не локальная папка чата, а в проекте есть build-скрипт —
      // собираем в изолированном контейнере и ищем артефакты снова.
      let siteRoot = await findSiteRoot(sourceDir);
      if (!siteRoot && !isLocal && (await hasBuildScript(sourceDir))) {
        await job.updateProgress(55);
        await buildInSandbox(sourceDir);
        siteRoot = await findSiteRoot(sourceDir);
      }
      if (!siteRoot) {
        throw new Error(
          `в ${zipStagingDir ? "архиве" : isLocal ? "папке проекта" : "репозитории"} не найден index.html — ` +
            "нет готовой статики (корень/public/dist/build) и нечего собрать (нет npm build-скрипта или сборка не дала index.html)"
        );
      }

      const destDir = path.join(SITES_ROOT, projectId);
      if (isLocal) {
        // Локальный деплой: сайт уже в destDir (web/чат писали файлы напрямую),
        // перезаписывать нечего — только гарантируем права для nginx в песочнице.
        await fs.mkdir(destDir, { recursive: true });
        await run("chmod", ["-R", "a+rX", destDir]);
      } else {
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
      }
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
  hasBuildScript,
  buildInSandbox,
  launchSandboxContainer,
  injectWatermark,
  validateSiteFiles,
};
