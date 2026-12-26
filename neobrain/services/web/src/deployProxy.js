const http = require("http");
const path = require("path");
const fs = require("fs/promises");
const express = require("express");
const prisma = require("./db");
const { cleanPreviewHtml } = require("./previewHtml");

const MODE = process.env.DEPLOY_SANDBOX_MODE || "static";
const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";
const SAFE_PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/;

const lastLogAt = new Map();
function logOnce(projectId, msg) {
  const now = Date.now();
  const last = lastLogAt.get(projectId) || 0;
  if (now - last > 60000) {
    console.error(`[deploy-proxy] сайт ${projectId}: ${msg}`);
    lastLogAt.set(projectId, now);
  }
}

const STUB_HTML = `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8">
<title>Сайт обновляется</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f1423;color:#e2e8f0;text-align:center;padding:20px}
.card{max-width:480px;padding:40px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:16px}
h1{font-size:1.5rem;margin-bottom:16px;font-weight:700}
p{color:#8892b0;line-height:1.6;font-size:0.95rem;margin:0}
.spinner{width:40px;height:40px;border:3px solid #2a3142;border-top-color:#818cf8;border-radius:50%;animation:spin 1s linear infinite;margin:0 auto 24px}
@keyframes spin{to{transform:rotate(360deg)}}
</style></head>
<body>
<div class="card">
<div class="spinner"></div>
<h1>⏳ Сайт обновляется</h1>
<p>Мы пересобираем сайт. Обычно это занимает 30–60 секунд.<br>Пожалуйста, обновите страницу через минуту.</p>
</div>
</body></html>`;

function proxyToContainer(req, res, projectId, type) {
  const isDynamic = type === "dynamic";
  const upstreamHost = isDynamic ? `app-${projectId}` : `site-${projectId}`;
  const upstreamPort = isDynamic ? 3000 : 80;
  const upstreamHeaders = { ...req.headers, host: upstreamHost };
  // Не отдаём клиентскому контейнеру сессию платформы и CSRF-токен.
  for (const h of ["cookie", "authorization", "x-csrf-token", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto"]) {
    delete upstreamHeaders[h];
  }
  const options = {
    hostname: upstreamHost,
    port: upstreamPort,
    path: req.url || "/",
    method: req.method,
    headers: upstreamHeaders,
    timeout: 10_000,
  };
  const proxyReq = http.request(options, (proxyRes) => {
    const headers = {
      ...proxyRes.headers,
      "content-security-policy": PREVIEW_CSP,
      // dynamic-приложение может присылать свой DENY — для локального
      // превью это не должно ломать iframe.
      "x-frame-options": "SAMEORIGIN",
    };
    delete headers["set-cookie"];
    res.writeHead(proxyRes.statusCode || 502, headers);
    proxyRes.pipe(res);
  });
  proxyReq.on("timeout", () => proxyReq.destroy(new Error("upstream timeout")));
  proxyReq.on("error", (err) => {
    logOnce(projectId, err.message);
    if (!res.headersSent) {
      res.status(503).type("html").send(STUB_HTML);
    }
  });
  req.pipe(proxyReq);
}

const router = express.Router();

// Превью и статические сайты отдаются с основного домена neobrain.site.
// Без sandbox пользовательский JS получил бы доступ к cookie/API кабинета.
// Уникальный opaque origin: скрипты работают, но same-origin доступа нет.
const PREVIEW_CSP = "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads; frame-ancestors 'self' https://neobrain.site https://www.neobrain.site;";
router.use((req, res, next) => {
  res.setHeader("Content-Security-Policy", PREVIEW_CSP);
  res.setHeader("Referrer-Policy", "no-referrer");
  // X-Frame-Options уже выставлен securityHeaders как SAMEORIGIN для /p/.
  next();
});

// Кэш метаданных проекта (30 сек), чтобы не дёргать БД на каждый ассет.
// В кэше именно то, что нужно для доступа: тип, публикация, владелец.
const metaCache = new Map();
const META_TTL_MS = 30_000;

async function getProjectMeta(projectId) {
  const cached = metaCache.get(projectId);
  if (cached && Date.now() - cached.at < META_TTL_MS) return cached.meta;
  try {
    const meta = await prisma.project.findUnique({
      where: { id: projectId },
      select: { type: true, published: true, ownerId: true },
    });
    if (meta) metaCache.set(projectId, { meta, at: Date.now() });
    return meta; // null — проекта нет
  } catch (err) {
    // Fail-closed: при сбое БД не раздаём файлы (не знаем, черновик или нет).
    console.error("[deploy-proxy] не удалось прочитать проект:", err.message);
    return undefined;
  }
}

// express.static следует симлинкам. В общей папке SITES_ROOT клиент может
// создать symlink на чужой проект, поэтому перед отдачей проверяем реальный
// путь и запрещаем симлинки в цепочке.
async function ensureStaticPathSafe(projectId, reqUrl) {
  let raw;
  try {
    raw = decodeURIComponent(String(reqUrl || "/").split("?")[0]);
  } catch {
    return null;
  }
  const prefix = "/" + projectId;
  if (raw !== prefix && !raw.startsWith(prefix + "/")) return null;
  const rel = raw.slice(prefix.length) || "/";
  const root = path.resolve(SITES_ROOT, projectId);
  const target = path.resolve(root, "." + rel);
  if (target !== root && !target.startsWith(root + path.sep)) return null;

  const realRoot = await fs.realpath(root).catch(() => null);
  if (!realRoot) return null;

  let cur = target;
  while (cur === root || cur.startsWith(root + path.sep)) {
    const st = await fs.lstat(cur).catch(() => null);
    if (st?.isSymbolicLink()) return null;
    if (st) {
      const real = await fs.realpath(cur).catch(() => null);
      if (!real || (real !== realRoot && !real.startsWith(realRoot + path.sep))) return null;
    }
    if (cur === root) break;
    cur = path.dirname(cur);
  }
  return target;
}

router.use("/:projectId", async (req, res) => {
  const { projectId } = req.params;
  if (!SAFE_PROJECT_ID.test(projectId)) return res.status(404).send("Not found");

  const meta = await getProjectMeta(projectId);
  if (meta === undefined) return res.status(503).type("html").send(STUB_HTML);
  if (!meta) return res.status(404).send("Not found");

  // ЧЕРНОВИК (не опубликован) виден только владельцу. Раньше /p/<id>/ отдавал
  // файлы любого проекта без проверки — это утечка исходников по угаданному/
  // подсмотренному UUID. Опубликованные сайты остаются публичными.
  // Исключение — шеринг-ссылка: владелец явно создал токен, чтобы показать
  // результат клиенту без входа (?share=<token>).
  if (!meta.published) {
    const shared = await (async () => {
      const token = String(req.query.share || "");
      if (!/^[0-9a-f]{32}$/.test(token)) return false;
      const link = await prisma.projectShareLink
        .findFirst({ where: { projectId, token, revokedAt: null } })
        .catch(() => null);
      return !!link;
    })();
    if (!shared && (!req.user || req.user.id !== meta.ownerId)) {
      return res.status(404).send("Not found");
    }
  }

  // Per-project routing: static → файлы с диска, dynamic → контейнер.
  const type = meta.type || "static";

  if (type === "dynamic" && MODE === "container") {
    return proxyToContainer(req, res, projectId, type);
  }

  // Превью в IDE просит ?preview=1: отдаём index.html с серверной чисткой
  // (реклама/виджет/трекер) и темой IDE. Делаем это на сервере, потому что
  // CSP sandbox делает origin iframe непрозрачным для родителя.
  if (req.query.preview === "1" && (req.path === "/" || req.path === "/index.html")) {
    const indexPath = await ensureStaticPathSafe(projectId, "/" + projectId + "/index.html");
    if (!indexPath) return res.status(404).send("Not found");
    const html = await fs.readFile(indexPath, "utf8").catch(() => null);
    if (html == null) return res.status(404).send("Not found");
    res.set("Cache-Control", "no-store");
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(cleanPreviewHtml(html, req.query.theme));
    return;
  }

  // static (или dynamic без container-режима) → отдаём файлы с диска.
  const safeTarget = await ensureStaticPathSafe(projectId, req.originalUrl.replace(/^\/p/, ""));
  if (!safeTarget) return res.status(404).send("Not found");
  return express.static(path.join(SITES_ROOT, projectId), { redirect: true })(req, res, () =>
    res.status(404).send("Not found")
  );
});

module.exports = router;
