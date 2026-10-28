const http = require("http");
const path = require("path");
const express = require("express");
const prisma = require("./db");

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
  const options = {
    hostname: upstreamHost,
    port: upstreamPort,
    path: req.url || "/",
    method: req.method,
    headers: { ...req.headers, host: upstreamHost },
    timeout: 10_000,
  };
  const proxyReq = http.request(options, (proxyRes) => {
    const headers = { ...proxyRes.headers, "content-security-policy": PREVIEW_CSP };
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
  res.removeHeader("X-Frame-Options");
  next();
});

// Кэш типов проектов (60 сек), чтобы не дёргать БД на каждый запрос.
const typeCache = new Map();
const TYPE_TTL_MS = 60_000;

async function getProjectType(projectId) {
  const cached = typeCache.get(projectId);
  if (cached && Date.now() - cached.at < TYPE_TTL_MS) return cached.type;
  try {
    const row = await prisma.project.findUnique({
      where: { id: projectId },
      select: { type: true },
    });
    const type = row?.type || "static";
    typeCache.set(projectId, { type, at: Date.now() });
    return type;
  } catch (err) {
    // При сбое БД — безопасный дефолт: static (файлы с диска)
    return "static";
  }
}

router.use("/:projectId", async (req, res) => {
  const { projectId } = req.params;
  if (!SAFE_PROJECT_ID.test(projectId)) return res.status(404).send("Not found");

  // Per-project routing: static → файлы с диска, dynamic → контейнер.
  const type = await getProjectType(projectId);

  if (type === "dynamic" && MODE === "container") {
    return proxyToContainer(req, res, projectId, type);
  }

  // static (или dynamic без container-режима) → отдаём файлы с диска.
  return express.static(path.join(SITES_ROOT, projectId), { redirect: true })(req, res, () =>
    res.status(404).send("Not found")
  );
});

module.exports = router;
