// =============================================================================
//  WORKER: слушает очереди Redis и выполняет тяжёлые задачи в фоне.
//  API кладёт задачу и сразу отдаёт task_id; результат воркер пишет в
//  returnvalue задачи (его читает /api/tasks/:queue/:id) и/или в БД.
//
//  Очереди: seo-audit, game-release, deploy.
// =============================================================================
const { Worker } = require("bullmq");
const { readSecret } = require("./secrets");
const IORedis = require("ioredis");
const { PrismaClient } = require("@prisma/client");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const path = require("path");
const os = require("os");
const codeValidator = require("./codeValidator");
const { fetchPublic } = require("./ssrf");
const { slugify } = require("./slugify");
const { notifyTaskDone } = require("./notify-webhook");
const { runPythonInSandbox } = require("./pythonSandbox");
const { runCommandInSandbox } = require("./commandSandbox");

const prisma = new PrismaClient();
const connection = new IORedis(process.env.REDIS_URL || "redis://127.0.0.1:6379", {
  maxRetriesPerRequest: null,
});
const GATEWAY = process.env.LLM_GATEWAY_URL || "http://127.0.0.1:8090";
// L11-FIX.2: межсервисный bearer-токен к llm-gateway (тот же GATEWAY_AUTH_TOKEN).
const GATEWAY_TOKEN = readSecret("GATEWAY_AUTH_TOKEN") || process.env.GATEWAY_AUTH_TOKEN || "";
const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";

// --- Автопостинг релизов в VK (фаза C2, 5MB2_ENHANCEMENT_PLAN.md) ------------
// Сообщество 5mb2online публикует новые релизы/анонсы/новости автоматически
// при публикации записи через CMS. Токен — тот же VK_COMMUNITY_TOKEN из .env
// (его уже использует /opt/vk-listener для переписки с админом).
// Требования на стороне VK: у сообщества включён «доступ к стене через API»
// (wall.post), у токена — право wall. Если VK не настроен/недоступен — пост
// НЕ роняет задачу (публикация в БД уже сделана), иначе ретрай BullMQ задвоил
// бы пост. Дедупликация — Redis SETNX по id релиза.
const VK_TOKEN = process.env.VK_COMMUNITY_TOKEN || "";
const VK_GROUP_ID = process.env.VK_GROUP_ID || ""; // числовой id, если известен
const VK_GROUP_SCREEN = process.env.VK_GROUP_SCREEN_NAME || ""; // напр. "5mb2online"
const VK_POST_KINDS = (process.env.VK_POST_KINDS || "release,news,announce")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
let vkGroupOwnerIdCache = null;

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
// L9-FIX.2: жёсткая валидация projectId из BullMQ-job. Тот же шаблон, что и в
// deployProxy.js (SAFE_PROJECT_ID) — защищает от подстановки пути в `docker run -v`
// и `docker rm -f site-<id>` (чтение произвольных путей хоста). Worker НЕ должен
// доверять job.data без этой проверки.
const SAFE_PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/;
function assertSafeProjectId(projectId) {
  if (typeof projectId !== "string" || !SAFE_PROJECT_ID.test(projectId)) {
    throw new Error(`Недопустимый projectId: ${JSON.stringify(projectId)} (ожидается [a-zA-Z0-9_-]{1,64})`);
  }
}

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
    // SSRF-защита: только публичные http(s) URL, редиректы проверяются каждый
    const resp = await fetchPublic(url, { timeoutMs: 15000 });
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
    // Персистим отчёт в БД (личный кабинет + экспорт в PDF). Раньше результат
    // жил только в returnvalue очереди BullMQ (removeOnComplete) и «испарялся».
    // Ошибка записи не должна ронять задачу: PDF можно отдать из returnvalue
    // в течение короткого окна, а история в кабинете — это бонус к LTV.
    let reportId = null;
    if (job.data.userId) {
      try {
        const report = await prisma.seoAuditReport.create({
          data: {
            userId: job.data.userId,
            projectId: job.data.projectId || null,
            title: `SEO-аудит · ${new Date().toLocaleDateString("ru-RU")}`,
            summary,
            results,
            urlCount: results.length,
            withIssues: summary.withIssues,
          },
        });
        reportId = report.id;
      } catch (err) {
        console.error("[seo-audit] не удалось сохранить отчёт в БД:", err.message);
      }
    }
    // Webhook-уведомление владельцу (ТЗ П.5): письмо уходит асинхронно,
    // не роняет задачу.
    notifyTaskDone({
      task: "seoAudit",
      userId: job.data.userId || null,
      projectId: job.data.projectId || null,
      status: "ok",
      title: "SEO-аудит завершён",
      detail: `Проверено страниц: ${summary.total}, с замечаниями: ${summary.withIssues}`,
    });
    return { summary, results, reportId }; // reportId попадёт в returnvalue задачи
  },
  { connection, concurrency: 2 }
).on("failed", (job, err) => console.error("[seo-audit] упала", job?.id, err.message));

// ---------------------------------------------------------------------------
//  VK: публикация поста о релизе/новости в сообщество 5mb2online (фаза C2).
//  Никаких внешних зависимостей — голый fetch к api.vk.com, как в vk-listener.
// ---------------------------------------------------------------------------
const VK_API = "https://api.vk.com/method";
const VK_VERSION = "5.199";

// vkCall: POST api.vk.com/method/<method> с access_token (обычный form-urlencoded).
async function vkCall(method, params) {
  const body = new URLSearchParams({ ...params, access_token: VK_TOKEN, v: VK_VERSION }).toString();
  const resp = await fetch(`${VK_API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json();
  if (data.error) throw new Error(`VK ${method}: ${data.error.error_code} ${data.error.error_msg}`);
  return data.response;
}

// Определяем owner_id стены: -<group_id> (числовой) или по screen_name.
async function vkGroupOwnerId() {
  if (vkGroupOwnerIdCache) return vkGroupOwnerIdCache;
  if (!VK_TOKEN) return null;
  let ownerId = null;
  if (VK_GROUP_ID && /^-?\d+$/.test(String(VK_GROUP_ID))) {
    ownerId = -Math.abs(Number(VK_GROUP_ID));
  } else if (VK_GROUP_SCREEN) {
    try {
      const g = await vkCall("groups.getById", { group_id: VK_GROUP_SCREEN });
      if (g && g[0] && g[0].id) ownerId = -Math.abs(g[0].id);
    } catch (e) {
      console.warn("[vk] не смог узнать id группы:", e.message);
    }
  }
  vkGroupOwnerIdCache = ownerId;
  return ownerId;
}

// Публикует пост. Не бросает исключения наружу (фатальная ошибка VK не должна
// ронять задачу), всегда возвращает { posted: boolean, detail: string }.
async function vkPostRelease(rel) {
  if (!VK_TOKEN || !VK_POST_KINDS.includes(rel.kind)) {
    return { posted: false, detail: "vk не настроен или kind не в списке" };
  }
  const ownerId = await vkGroupOwnerId();
  if (!ownerId) return { posted: false, detail: "нет owner_id группы" };

  // Дедупликация: при ретрае BullMQ (attempts>1) не публикуем дважды.
  const dedupKey = `vk:post:release:${rel.id}`;
  const claimed = await connection.set(dedupKey, "1", "EX", 60 * 60 * 24 * 7, "NX");
  if (!claimed) return { posted: false, detail: "уже публиковался (dedup)" };

  const game = rel.gameSlug
    ? await prisma.game.findUnique({ where: { slug: rel.gameSlug }, select: { title: true } }).catch(() => null)
    : null;
  const kindLabel = { release: "🎮 Релиз", patch: "🔧 Патч", news: "📰 Новость", announce: "📣 Анонс" }[rel.kind] || "5MB2 GAMES";
  const plainBody = (rel.body || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const title = rel.title || game?.title || "5MB2 GAMES";
  const link = rel.kind === "news"
    ? `https://5mb2.ru/games/blog/${rel.slug || ""}`
    : game
      ? `https://5mb2.ru/games/game/${rel.gameSlug}`
      : "https://5mb2.ru/games/releases";

  // wall.post: from_group — от имени сообщества; message с обрезанным телом.
  const message = [
    `${kindLabel}: ${title}`,
    plainBody.slice(0, 350),
    "",
    link,
    "#5MB2 #инди_игры #браузерные_игры",
  ].filter(Boolean).join("\n");

  try {
    await vkCall("wall.post", { owner_id: ownerId, from_group: 1, message, v: VK_VERSION });
    console.log(`[vk] опубликован релиз ${rel.id} («${title}») на стену ${ownerId}`);
    return { posted: true, detail: "ok" };
  } catch (e) {
    console.error(`[vk] не удалось опубликовать ${rel.id}:`, e.message);
    return { posted: false, detail: e.message };
  }
}

// ---------------------------------------------------------------------------
//  2) ПУБЛИКАЦИЯ РЕЛИЗА ИГРЫ: помечаем запись опубликованной.
//     (Здесь же инвалидируем кэш страниц и шлём авто-пост в VK — фаза C2.)
// ---------------------------------------------------------------------------
new Worker(
  "game-release",
  async (job) => {
    const { releaseId } = job.data;
    const existing = await prisma.gameRelease.findUnique({ where: { id: releaseId } });
    if (!existing) throw new Error("релиз не найден");

    // Волна 7: у статьи/новости генерируем slug из заголовка (транслит), если
    // его ещё нет — отдельный URL /games/blog/:slug для индексации каждой
    // записи. Уникальность в пределах kind (см. @@unique([kind, slug])).
    let slug = existing.slug;
    if (!slug) {
      const base = slugify(existing.title);
      let candidate = base;
      let i = 2;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const clash = await prisma.gameRelease.findFirst({
          where: { kind: existing.kind, slug: candidate, id: { not: existing.id } },
          select: { id: true },
        });
        if (!clash) break;
        candidate = `${base}-${i++}`;
      }
      slug = candidate;
    }

    const rel = await prisma.gameRelease.update({
      where: { id: releaseId },
      data: { published: true, publishedAt: new Date(), slug },
    });

    // C2: авто-пост в VK после успешной публикации. Ошибка VK не роняет задачу
    // (пост уже опубликован в БД) — дедуп-ключ в Redis не даст задвоить пост.
    const vk = await vkPostRelease(rel);

    return { published: true, id: rel.id, slug, gameSlug: rel.gameSlug, title: rel.title, vk };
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
<a href="https://neobrain.site/?utm_source=watermark&utm_medium=deployed_site" target="_blank" rel="noopener"
   style="position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:8px;
          background:#111827;color:#fff;padding:10px 14px;border-radius:999px;
          font:14px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;
          text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.28);">
  <span style="font-size:17px;line-height:1;">🧠</span>
  <span>Этот сайт создан ИИ на <b>Neobrain.site</b> за 30 секунд.<br>Попробовать бесплатно →</span>
</a>
`;

// Трекер аналитики клиентских сайтов (2026-10-25). Вставляется в каждый
// .html при деплое — тот же обход файлов, что и водяной знак.
// data-project → track.js шлёт page_view на /api/analytics/track.
const TRACKER_HTML = (projectId) => `
<!-- neobrain-tracker: добавлено автоматически при деплое (services/worker) -->
<script src="https://neobrain.site/static/neobrain/js/track.js?v=2" data-project="${projectId}"></script>
`;

// Виджет-консультант для посетителей сайта (2026-10-29).
const WIDGET_HTML = (projectId) => `
<!-- neobrain-widget: AI-консультант на сайте клиента -->
<script src="https://neobrain.site/static/neobrain/js/site-widget.js?v=1" data-project="${projectId}" defer></script>
`;

// Проставляет водяной знак + трекер в КАЖДЫЙ .html-файл сайта, перед </body>.
// Идемпотентно: проверяем маркеры neobrain-watermark / data-project.
async function injectWatermark(dir, projectId) {
  // 2026-10-30: рекламная плашка «Этот сайт создан ИИ на Neobrain.site за
  // 30 секунд» УБРАНА по требованию владельца — перекрывала контент и не несла
  // смысла для посетителя. Здесь же чистим уже опубликованные сайты: если в
  // HTML осталась старая плашка, удаляем её при ближайшем деплое проекта.
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await injectWatermark(full, projectId);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
      let html = await fs.readFile(full, "utf8").catch(() => null);
      if (html == null) continue;
      let changed = false;

      // 1) Удаляем старый водяной знак (если он был вставлен раньше).
      if (html.includes("neobrain-watermark")) {
        const cleaned = html
          .replace(/<!--\s*neobrain-watermark[^>]*-->[\s\S]*?<\/a>\s*/gi, "")
          .replace(/<a\b[^>]*neobrain-watermark[\s\S]*?<\/a>\s*/gi, "");
        if (cleaned !== html) { html = cleaned; changed = true; }
      }

      // 2) Трекер (если передан projectId и ещё нет)
      if (projectId && !html.includes(`data-project="${projectId}"`)) {
        const tracker = TRACKER_HTML(projectId);
        html = /<\/body>/i.test(html)
          ? html.replace(/<\/body>/i, `${tracker}\n</body>`)
          : html + tracker;
        changed = true;
      }

      // 3) Виджет-консультант (если ещё нет)
      if (projectId && !html.includes("neobrain-widget")) {
        const widget = WIDGET_HTML(projectId);
        html = /<\/body>/i.test(html)
          ? html.replace(/<\/body>/i, `${widget}\n</body>`)
          : html + widget;
        changed = true;
      }

      if (changed) await fs.writeFile(full, html, "utf8");
    }
  }
}

// Файлы деплоя пишет worker (root), а web-агент работает под node (uid 1000).
// Без смены владельца агент не может редактировать сайт: EACCES.
async function chownTree(dir, uid = 1000, gid = 1000) {
  try {
    const st = await fs.lstat(dir);
    await fs.chown(dir, uid, gid).catch(() => {});
    if (!st.isDirectory()) return;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      await fs.chown(full, uid, gid).catch(() => {});
      if (e.isDirectory()) await chownTree(full, uid, gid);
    }
  } catch (e) { /* не критично для деплоя */ }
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


// --- Авто-создание поддомена при успешном деплое ---------------------------
// После того как проект стал live, создаём job для <slug>.neobrain.site.
// Host-cron (process-pending-domains.sh) применит Nginx + SSL.
const TRANSLIT_WORKER = { "а":"a","б":"b","в":"v","г":"g","д":"d","е":"e","ё":"e","ж":"zh","з":"z","и":"i","й":"i","к":"k","л":"l","м":"m","н":"n","о":"o","п":"p","р":"r","с":"s","т":"t","у":"u","ф":"f","х":"kh","ц":"ts","ч":"ch","ш":"sh","щ":"sch","ъ":"","ы":"y","ь":"","э":"e","ю":"iu","я":"ia" };
function slugifyWorker(input) {
  const s = String(input || "").trim().toLowerCase();
  let out = "", lastDash = false;
  for (const ch of s) {
    let c = TRANSLIT_WORKER[ch] !== undefined ? TRANSLIT_WORKER[ch] : ch;
    if (/[a-z0-9]/.test(c)) { out += c; lastDash = false; }
    else if (!lastDash && out.length) { out += "-"; lastDash = true; }
  }
  out = out.replace(/^-+|-+$/g, "");
  return (out || "site").slice(0, 40);
}

async function autoProvisionSubdomain(projectId) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, name: true, slug: true, type: true, status: true, published: true },
    });
    if (!project) return;
    // Создаём поддомен только для опубликованных проектов.
    if (!project.published) {
      console.log(`[auto-subdomain] ${projectId}: проект не опубликован — поддомен не создаём`);
      return;
    }
    // Dynamic тоже получает поддомен: process-pending-domains.sh сделает
    // для него proxy_pass на web /p/<id>/ (web в sandbox-сети, видит app-<id>).
    // Для static — alias на папку (как раньше).
    
    // Если meta уже есть — проверяем его статус:
    //  - "live"  → всё работает, выходим;
    //  - "suspended" / "disabled" / "error" → реанимируем (это publish после unpublish).
    const jobsDir = "/data/sites/.nginx-configs";
    const existingMeta = project.slug
      ? path.join(jobsDir, `${project.slug}.meta.json`)
      : null;
    if (existingMeta) {
      try {
        const raw = await fs.readFile(existingMeta, "utf8");
        const m = JSON.parse(raw);
        if (m.status === "live") {
          console.log(`[auto-subdomain] ${projectId}: уже live (slug=${project.slug}) — пропускаем`);
          return;
        }
        // Реанимация: было suspended/disabled/error → ставим pending
        m.status = "pending";
        m.error = null;
        await fs.writeFile(existingMeta, JSON.stringify(m, null, 2) + "\n", "utf8");
        console.log(`[auto-subdomain] ${projectId}: реанимация ${project.slug} (${m.status} → pending)`);
        return;
      } catch (err) {
        // meta.json повреждён — пересоздадим ниже
        console.warn(`[auto-subdomain] ${projectId}: meta.json битый, пересоздаём:`, err.message);
      }
    }
    
    // Генерируем slug (уникальный).
    let slug = project.slug;
    if (!slug) {
      const base = slugifyWorker(project.name || "site");
      const reserved = new Set(["www","api","admin","mail","smtp","ftp","ns1","ns2","static","cdn","assets","app","console","neobrain"]);
      let candidate = reserved.has(base) ? base + "-site" : base;
      let attempt = 0;
      while (attempt < 50) {
        const dup = await prisma.project.findUnique({ where: { slug: candidate }, select: { id: true } });
        if (!dup || dup.id === project.id) { slug = candidate; break; }
        attempt++;
        candidate = `${base}-${attempt + 1}`.slice(0, 48);
      }
      if (!slug) return;
      await prisma.project.update({ where: { id: project.id }, data: { slug } });
    }
    
    const host = `${slug}.neobrain.site`;
    await fs.mkdir(jobsDir, { recursive: true });
    
    // HTTP-конфиг (для certbot).
    const conf = `# Auto-generated for project ${project.id} (${host}).
server {
    listen 80;
    listen [::]:80;
    server_name ${host};
    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { return 301 https://$host$request_uri; }
}
`;
    await fs.writeFile(path.join(jobsDir, `${slug}.conf`), conf, "utf8");
    
    // Meta: pending (cron применит и выпустит SSL).
    await fs.writeFile(path.join(jobsDir, `${slug}.meta.json`), JSON.stringify({
      slug,
      host,
      projectId: project.id,
      type: "subdomain",
      projectType: project.type, // static | dynamic
      status: "pending",
      email: process.env.ADMIN_EMAIL || "admin@neobrain.site",
      serverIp: "77.91.94.29",
      createdAt: new Date().toISOString(),
      error: null,
    }, null, 2) + "\n", "utf8");
    
    console.log(`[deploy] auto-subdomain: ${host} (project ${project.id})`);
  } catch (err) {
    console.error("[deploy] auto-subdomain error:", err.message);
  }
}

// Снять поддомен с публикации: помечаем meta.json как "disabled", cron
// process-pending-domains.sh увидит и отключит nginx-конфиг (вернёт 410).
async function deactivateSubdomain(projectId) {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, slug: true },
    });
    if (!project || !project.slug) return;
    const jobsDir = "/data/sites/.nginx-configs";
    const metaPath = path.join(jobsDir, `${project.slug}.meta.json`);
    try {
      const raw = await fs.readFile(metaPath, "utf8");
      const meta = JSON.parse(raw);
      meta.status = "disabled";
      meta.error = null;
      await fs.writeFile(metaPath, JSON.stringify(meta, null, 2) + "\n", "utf8");
      console.log(`[deactivate-subdomain] ${projectId}: ${project.slug}.neobrain.site → disabled`);
    } catch {
      // meta.json нет — значит поддомен и не создавался, ничего не делаем
    }
  } catch (err) {
    console.error("[deactivate-subdomain] error:", err.message);
  }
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
  // L9-FIX.2: не даём невалидному projectId дойти до docker run/rm — см. SAFE_PROJECT_ID.
  assertSafeProjectId(projectId);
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
    "always",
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
    // Слова-маркеры заглушек/пропусков. Проверяем ТОЛЬКО вне HTML-комментариев:
  // в комментариях нормально писать пояснения вида "SVG-заглушка для fallback",
  // и это не должно валить деплой.
  const withoutHtmlComments = content.replace(/<!--[\s\S]*?-->/g, "");
  if (/(?:остальн[а-я]*\s+аналогичн[а-я]*|здесь\s+будет|вставьт[а-я]*|допишит[а-я]*|заглушк[а-я]*|lorem\s+ipsum|TODO|FIXME)/i.test(withoutHtmlComments)) return true;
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


// =============================================================================
//  DYNAMIC DEPLOY (Phase 4.1 MVP, Cursor-level: изоляция + лимиты + healthcheck)
//  - sourceDir: папка с package.json (Node.js) — local или ZIP-staging.
//  - Свой Dockerfile — используется; иначе .neobrain.Dockerfile (не трогает user).
//  - Build: изолированно, --memory/--cpus из BUILD_*.
//  - Run: app-<id> в neobrain_sandbox, --restart always, --cap-drop ALL.
//  - Healthcheck: docker exec app-<id> wget localhost:3000, retry до 60с.
//  - Worker НЕ в sandbox-сети (намеренно): docker exec работает через сокет,
//    web (он в sandbox) проксирует трафик через deployProxy.js → app-<id>:3000.
// =============================================================================
// =============================================================================
//  RESOURCE LIMITS ПО ТАРИФУ (Phase 6.1)
//  Free / нет подписки → 256MB / 0.25 CPU / 128 pids
//  Starter             → 512MB / 0.5  CPU / 256 pids
//  Pro                 → 2GB   / 2    CPU / 512 pids
//  Дублирует subscriptionController.getActivePlan — worker не зависит от web.
// =============================================================================
const PLAN_LIMITS = {
  free:    { memory: "256m", cpus: "0.25", pids: "128" },
  starter: { memory: "512m", cpus: "0.5",  pids: "256" },
  pro:     { memory: "2g",   cpus: "2",    pids: "512" },
};
async function getResourceLimits(ownerId) {
  let plan = "free";
  if (ownerId) {
    try {
      const sub = await prisma.subscription.findUnique({ where: { userId: ownerId } });
      if (sub && sub.status === "active" && sub.plan !== "free") {
        if (!sub.expiresAt || sub.expiresAt.getTime() > Date.now()) plan = sub.plan;
      }
    } catch (e) {
      console.warn("[deploy-dynamic] не смог получить тариф, использую free:", e.message);
    }
  }
  return { plan, ...PLAN_LIMITS[plan] };
}

// =============================================================================
//  ЖУРНАЛ ДЕПЛОЕВ (Phase 8). Пишет запись в deploy_logs при каждом деплое.
//  Не роняет деплой, если запись не удалась (побочный эффект, не критично).
// =============================================================================
async function logDeploy(projectId, status, error, durationMs, trigger = "manual") {
  try {
    await prisma.deployLog.create({
      data: {
        projectId,
        status,
        error: error ? String(error).slice(0, 2000) : null,
        durationMs,
        trigger,
      },
    });
  } catch (e) {
    console.error(`[deploy-log] не удалось записать DeployLog для ${projectId}:`, e.message);
  }
}

async function deployDynamicContainer({ projectId, sourceDir }) {
  assertSafeProjectId(projectId);
  const containerName = `app-${projectId}`;
  const imageName = `neobrain-app-${projectId}:latest`;

  // 1. Определяем стек: Node.js (package.json) или Python (requirements.txt)
  const hasPkg = await fs.access(path.join(sourceDir, "package.json")).then(() => true).catch(() => false);
  const hasReq = await fs.access(path.join(sourceDir, "requirements.txt")).then(() => true).catch(() => false);
  const hasPyEntry = await fs.access(path.join(sourceDir, "app.py")).then(() => true).catch(() => false)
    || await fs.access(path.join(sourceDir, "main.py")).then(() => true).catch(() => false)
    || await fs.access(path.join(sourceDir, "server.py")).then(() => true).catch(() => false);

  let stack = null;
  let pkg = null;
  if (hasPkg) {
    stack = "node";
    try {
      pkg = JSON.parse(await fs.readFile(path.join(sourceDir, "package.json"), "utf8"));
    } catch {
      throw new Error("package.json повреждён — не удалось распарсить.");
    }
    if (!pkg.scripts || !pkg.scripts.start) {
      throw new Error("package.json не содержит scripts.start — нужна команда запуска (npm start).");
    }
  } else if (hasReq || hasPyEntry) {
    stack = "python";
    if (!hasPyEntry) {
      throw new Error("Python-проект: нужен app.py / main.py / server.py (или Procfile) — точка входа.");
    }
  } else {
    throw new Error(
      "Web Application требует package.json (Node.js) или requirements.txt + app.py/main.py (Python). " +
      "Сгенерируйте серверный код в чате или загрузите проект с сервером."
    );
  }
  console.log(`[deploy-dynamic] ${projectId}: стек = ${stack}`);

  // 2. Dockerfile: свой (user) или сгенерированный (не перезаписываем user)
  let buildDockerfile;
  const hasUserDockerfile = await fs.access(path.join(sourceDir, "Dockerfile")).then(() => true).catch(() => false);
  if (hasUserDockerfile) {
    buildDockerfile = path.join(sourceDir, "Dockerfile");
    console.log(`[deploy-dynamic] ${projectId}: используем Dockerfile проекта`);
  } else {
    buildDockerfile = path.join(sourceDir, ".neobrain.Dockerfile");
    let df;
    if (stack === "node") {
      df = [
        "# autogenerated by neobrain (Node.js)",
        "FROM node:22-alpine",
        "WORKDIR /app",
        "COPY package*.json ./",
        "RUN npm ci --omit=dev --no-audit --no-fund 2>/dev/null || npm install --omit=dev --no-audit --no-fund",
        "COPY . .",
        "ENV PORT=3000 NODE_ENV=production",
        "EXPOSE 3000",
        'CMD ["npm", "start"]',
      ].join("\n") + "\n";
    } else {
      // Python: entrypoint-скрипт пытается Procfile → gunicorn app:app → python app.py
      // (см. .neobrain.entrypoint.sh ниже). Это покрывает Flask/FastAPI/Django/plain.
      const entrySh = [
        "#!/bin/sh",
        "set -e",
        "if [ -f Procfile ]; then",
        "  cmd=$(grep -E '^web:' Procfile | head -1 | sed 's/^web: *//')",
        "  if [ -n \"$cmd\" ]; then exec sh -c \"$cmd\"; fi",
        "fi",
        "if [ -f app.py ]; then",
        "  if python -c 'import gunicorn' 2>/dev/null; then",
        "    exec gunicorn --bind 0.0.0.0:3000 --workers 2 --timeout 60 app:app 2>/dev/null || exec python app.py",
        "  fi",
        "  exec python app.py",
        "fi",
        "if [ -f main.py ]; then exec python main.py; fi",
        "if [ -f server.py ]; then exec python server.py; fi",
        "echo 'No entrypoint (app.py/main.py/server.py/Procfile)' >&2",
        "exit 1",
      ].join("\n") + "\n";
      await fs.writeFile(path.join(sourceDir, ".neobrain.entrypoint.sh"), entrySh, "utf8");
      await fs.chmod(path.join(sourceDir, ".neobrain.entrypoint.sh"), 0o755).catch(() => {});

      df = [
        "# autogenerated by neobrain (Python)",
        "FROM python:3.12-slim",
        "WORKDIR /app",
        "ENV PYTHONUNBUFFERED=1 PORT=3000",
        "# build-essential нужен для колёс без wheel (rare, но бывает)",
        "RUN apt-get update && apt-get install -y --no-install-recommends gcc && rm -rf /var/lib/apt/lists/*",
        "COPY requirements.txt* ./",
        "RUN if [ -f requirements.txt ]; then pip install --no-cache-dir -r requirements.txt; fi",
        "RUN pip install --no-cache-dir gunicorn",
        "COPY . .",
        "RUN chmod +x /app/.neobrain.entrypoint.sh",
        "EXPOSE 3000",
        'ENTRYPOINT ["/app/.neobrain.entrypoint.sh"]',
      ].join("\n") + "\n";
    }
    await fs.writeFile(buildDockerfile, df, "utf8");
    console.log(`[deploy-dynamic] ${projectId}: сгенерирован .neobrain.Dockerfile (${stack})`);
  }

  // 3. docker build (лимиты, таймаут)
  // docker build (legacy builder) НЕ знает --cpus (это флаг buildx/run).
  // Hard-лимит CPU для сборки не критичен (build — временная операция),
  // а fairness между параллельными сборками даёт --cpu-shares (relative weight).
  // ВАЖНО про пути (Docker-out-of-Docker):
  //  - docker build CONTEXT и -f DOCKERFILE читает CLI ВНУТРИ контейнера worker
  //    → нужны container-пути (/data/sites/...), НЕ toHostPath.
  //  - docker run -v HOST:CONTAINER интерпретирует ДЕМОН хоста
  //    → нужен toHostPath (см. launchSandboxContainer/buildInSandbox).
  // Здесь мы в build — значит container-пути.
  await run("docker", [
    "build", "-t", imageName,
    "-f", buildDockerfile,
    "--memory", BUILD_MEMORY_LIMIT,
    "--memory-swap", BUILD_MEMORY_LIMIT,
    "--cpu-shares", String(Math.max(2, Math.round(Number(BUILD_CPU_LIMIT) * 1024))),
    sourceDir,
  ], { timeout: BUILD_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 });

  // 4. Снести прежний app-<id> (редеплой)
  await run("docker", ["rm", "-f", containerName]).catch(() => {});

  // 5. docker run: лимиты из тарифа (Free/Starter/Pro → 256MB/512MB/2GB).
  //    Owner проекта нужен, чтобы найти Subscription. Если что-то пошло не так —
  //    getResourceLimits вернёт free (безопасный дефолт).
  const projectOwner = await prisma.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true },
  });
  const limits = await getResourceLimits(projectOwner?.ownerId);
  console.log(`[deploy-dynamic] ${projectId}: тариф=${limits.plan} (${limits.memory} RAM / ${limits.cpus} CPU / ${limits.pids} pids)`);

  await run("docker", [
    "run", "-d",
    "--name", containerName,
    "--network", SANDBOX_NETWORK,
    "--memory", limits.memory,
    "--memory-swap", limits.memory,
    "--cpus", limits.cpus,
    "--pids-limit", limits.pids,
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--restart", "always",
    "--label", "neobrain.app=1",
    "--label", `neobrain.projectId=${projectId}`,
    "-e", "PORT=3000",
    "-e", "NODE_ENV=production",
    imageName,
  ], { timeout: 60_000 });

  // 6. Healthcheck с retry до 60с
  //  - node:alpine содержит busybox wget → wget -qO-
  //  - python:3.12-slim НЕ содержит wget → используем встроенный urllib.request
  //    (иначе получаем Command not found, хотя приложение живо).
  const healthcheckCmd = stack === "python"
    ? ["python", "-c", "import urllib.request,sys;sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:3000/', timeout=2).status==200 else 1)"]
    : ["wget", "-qO-", "--timeout=2", "http://127.0.0.1:3000/"];
  const deadline = Date.now() + 60_000;
  let healthy = false;
  let lastErr = "";
  while (Date.now() < deadline) {
    try {
      // localhost в контейнере может резолвиться в IPv6 (::1), а Node/Express
      // по умолчанию слушает 0.0.0.0 (только IPv4). Явный 127.0.0.1 надёжнее.
      await run("docker", ["exec", containerName, ...healthcheckCmd], { timeout: 5_000 });
      healthy = true;
      break;
    } catch (e) {
      lastErr = String(e.message || e).slice(0, 200);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!healthy) {
    const logs = await run("docker", ["logs", "--tail", "50", containerName]).catch(() => "(логи недоступны)");
    console.error(`[deploy-dynamic] ${projectId}: healthcheck failed (${lastErr}). Logs:\n${logs}`);
    throw new Error(`Приложение не отвечает на :3000 после запуска. ${lastErr}`);
  }

  console.log(`[deploy-dynamic] ${projectId}: ${containerName} healthy`);
  return { containerName, imageName };
}

new Worker(
  "deploy",
  async (job) => {
    // Удаление проекта (кнопка «Удалить» в списке проектов): web уже удалил
    // запись в БД и папку SITES_ROOT/<id>, здесь только снимаем изолированный
    // Sandbox-контейнер site-<projectId> — у web-контейнера нет docker.sock,
    // поэтому снятие контейнера делегировано воркеру. Это единственная
    // оставшаяся работа очереди "deploy".
    const data = (job && job.data) || {};
    if (data.action === "delete") {
      if (!data.projectId || typeof data.projectId !== "string" || !/^[0-9a-f-]{8,64}$/i.test(data.projectId)) {
        return { deleted: false, error: "invalid projectId" };
      }
      await run("docker", ["rm", "-f", `site-${data.projectId}`]).catch(() => {});
      await run("docker", ["rm", "-f", `app-${data.projectId}`]).catch(() => {});
      return { deleted: true, projectId: data.projectId };
    }

    // ХОСТИНГ УБРАН ИЗ ПРОДУКТА (2026-10-31).
    // NeoBrain — IDE с ИИ-агентом, SEO и обучением; публикацию сайтов мы не
    // предоставляем. Остальные задачи deploy больше не выполняем: если старая
    // задача всё же попала в очередь, честно логируем и завершаем без сборки
    // образов (это экономит CPU/RAM и не создаёт контейнеры под клиентов).
    console.warn(
      "[worker] задача deploy проигнорирована: хостинг снят с продукта, projectId=" +
        (job && job.data && job.data.projectId)
    );
    return { skipped: true, reason: "hosting_removed" };
  },
  // Без connection BullMQ бросает "Worker requires a connection" прямо на
  // старте — и весь воркер падает (было: 0/1 и красный CD после сноса
  // хостинга, когда обработчик переписали и опции потерялись).
  { connection, concurrency: 1 }
);

new Worker(
  "deploy-legacy-disabled",
  async (job) => {
    const { projectId, repoUrl, zipStagingDir, source, action } = job.data;
    const isLocal = source === "local";

    // L9-FIX.2: первая строка обработчика — валидация projectId. Ни один путь
    // (docker run -v, docker rm -f, SITES_ROOT join) не выполняется с
    // невалидированным значением из Redis-очереди.
    assertSafeProjectId(projectId);
    const jobStart = Date.now(); // для durationMs в DeployLog

    // Удаление проекта (кнопка «Удалить» на странице «Мои сайты»): web уже
    // удалил запись в БД и папку SITES_ROOT/<id>, здесь только снимаем
    // изолированный Sandbox-контейнер site-<projectId> — у web-контейнера нет
    // docker.sock, поэтому снятие контейнера делегировано воркеру.
    if (action === "delete") {
      await run("docker", ["rm", "-f", `site-${projectId}`]).catch(() => {});
      await run("docker", ["rm", "-f", `app-${projectId}`]).catch(() => {});
      return { deleted: true, projectId };
    }

    // Публикация: помечаем published=true и создаём/активируем поддомен.
    // Деплой остаётся как был — status: "live", deployUrl: /p/<id>/.
    if (action === "publish") {
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        select: { published: true, status: true },
      });
      if (!project) return { error: "project not found" };
      if (project.status !== "live") {
        return { error: "сначала задеплойте проект", code: "not_deployed" };
      }
      await prisma.project.update({
        where: { id: projectId },
        data: { published: true, publishedAt: new Date() },
      });
      await autoProvisionSubdomain(projectId);
      console.log(`[publish] ${projectId}: опубликован`);
      return { published: true, projectId };
    }

    // Снятие с публикации: published=false, поддомен → disabled.
    if (action === "unpublish") {
      await prisma.project.update({
        where: { id: projectId },
        data: { published: false },
      });
      await deactivateSubdomain(projectId);
      console.log(`[unpublish] ${projectId}: снят с публикации`);
      return { unpublished: true, projectId };
    }

    // NEW (4.1): развилка static/dynamic ДО static-пайплайна.
    // Type передаёт projectController в job.data; fallback — из БД.
    let projectType = job.data.type;
    if (!projectType) {
      const row = await prisma.project.findUnique({ where: { id: projectId }, select: { type: true } }).catch(() => null);
      projectType = row?.type || "static";
    }
    if (projectType === "dynamic") {
      // Dynamic: собираем и запускаем app-контейнер. Static-пайплайн
      // (findSiteRoot/injectWatermark/code_validator) для dynamic НЕ применяется —
      // там нет index.html, а плейсхолдер-валидатор бессмысленен.
      // try/catch здесь обязателен: развилка находится ВЫШЕ старого try/catch
      // static-пайплайна, поэтому без него status/lastError в БД не обновятся.
      try {
        let dynSourceDir = null;
        if (isLocal) dynSourceDir = path.join(SITES_ROOT, projectId);
        else if (zipStagingDir) dynSourceDir = zipStagingDir;
        else throw new Error("dynamic: поддерживаются source=local и ZIP. Git-клонирование — в следующей фазе.");

        await job.updateProgress(10);
        const dynResult = await deployDynamicContainer({ projectId, sourceDir: dynSourceDir });
        await job.updateProgress(90);
        const dynUrl = `/p/${projectId}/`;
        await setProjectStatus(projectId, { status: "live", deployUrl: dynUrl, lastDeployedAt: new Date(), lastError: null });
        await logDeploy(projectId, "success", null, Date.now() - jobStart, "manual");
        // Поддомен создаётся только при publish (кнопка в UI).
        notifyTaskDone({
          task: "deploy", projectId, status: "ok",
          title: "Web Application запущено",
          detail: `Контейнер ${dynResult.containerName} слушает :3000`,
          url: dynUrl,
        });
        return { deployed: true, projectId, type: "dynamic", deployUrl: dynUrl, ...dynResult };
      } catch (err) {
        await setProjectStatus(projectId, {
          status: "error",
          lastError: String(err.message || err).slice(0, 500),
        });
        await logDeploy(projectId, "error", String(err.message || err), Date.now() - jobStart, "manual");
        notifyTaskDone({
          task: "deploy", projectId, status: "error",
          title: "Web Application не удалось запустить",
          detail: String(err.message || err).slice(0, 300),
        });
        throw err;
      }
    }
    // иначе — static-пайплайн ниже (без изменений)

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
        await run("git", ["-c", "core.symlinks=false", "clone", "--depth", "1", "--single-branch", repoUrl, tmpDir]);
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
      await injectWatermark(destDir, projectId);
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
      // Static-проекты обслуживает Nginx напрямую (без контейнеров).
      // Dynamic-проекты запускаются в изолированном контейнере app-<id>.
      const projectRow = await prisma.project.findUnique({
        where: { id: projectId },
        select: { type: true },
      });
      const projectType = projectRow?.type || "static";
      const isDynamic = projectType === "dynamic";

      if (SANDBOX_MODE === "container" && isDynamic) {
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
      await logDeploy(projectId, "success", null, Date.now() - jobStart, "manual");
      // Поддомен НЕ создаём автоматически — это делает только publish
      // (кнопка «Опубликовать» в UI). Деплой = черновик, доступен по /p/<id>/.
      await job.updateProgress(100);
      // Отдаём файлы пользователю node, чтобы агент мог их править.
      await chownTree(destDir, 1000, 1000);
      // Webhook-уведомление владельцу проекта (ТЗ П.5).
      notifyTaskDone({
        task: "deploy",
        projectId,
        status: "ok",
        title: "Деплой проекта успешен",
        detail: `Проект опубликован, ссылка: ${deployUrl}`,
        url: deployUrl,
      });
      return {
        deployed: true, projectId, repoUrl, deployUrl, sandboxMode: SANDBOX_MODE, containerName,
        codeValidator: validation.fixedFiles,
      };
    } catch (err) {
      await setProjectStatus(projectId, { status: "error", lastError: String(err.message || err).slice(0, 500) });
      await logDeploy(projectId, "error", String(err.message || err), Date.now() - jobStart, "manual");
      // Webhook-уведомление об ошибке (ТЗ П.5): письмо владельцу + алерт админу в VK.
      notifyTaskDone({
        task: "deploy",
        projectId,
        status: "error",
        title: "Деплой проекта не удался",
        detail: String(err.message || err).slice(0, 300),
      });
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

// ---------------------------------------------------------------------------
//  4) LEARN-CHECK: запуск Python-кода ученика в docker-песочнице.
//     Раньше это делал web, но у него нет /var/run/docker.sock — проверки
//     падали. Здесь есть сокет и образ python:3-alpine, изоляция полная:
//     --network none, лимиты CPU/RAM/PID, пользователь nobody.
// ---------------------------------------------------------------------------
new Worker("learn-check", async (job) => {
  const code = String((job.data && job.data.code) || "");
  if (!code) throw new Error("пустой код");
  if (code.length > 20000) throw new Error("слишком длинная программа");
  return runPythonInSandbox(code);
}, { connection });

// ---------------------------------------------------------------------------
//  5) RUN: команды агента в песочнице (Фаза 3.2).
//     web больше не делает spawn: он кладёт сюда {projectId, command, args,
//     cwd, timeoutMs}, worker поднимает одноразовый контейнер без сети, с
//     лимитами и только с папкой проекта. Результат возвращается как
//     {ok, exitCode, stdout, stderr, timedOut?}.
// ---------------------------------------------------------------------------
new Worker("run", async (job) => runCommandInSandbox(job.data), {
  connection,
  concurrency: 2,
}).on("failed", (job, err) => console.error("[run] упала", job?.id, err.message));

console.log("[worker] запущен, слушаю очереди: seo-audit, game-release, deploy, learn-check, run");

// Вспомогательная функция обращения к LLM-gateway (если задаче нужна модель).
async function callGateway(taskType, messages) {
  const headers = { "Content-Type": "application/json" };
  if (GATEWAY_TOKEN) headers.Authorization = `Bearer ${GATEWAY_TOKEN}`;
  const resp = await fetch(`${GATEWAY}/complete`, {
    method: "POST",
    headers,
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
