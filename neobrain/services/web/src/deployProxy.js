// =============================================================================
//  /p/:projectId/* — отдаёт опубликованный сайт клиента.
//
//  DEPLOY_SANDBOX_MODE=container (прод, см. docker-compose.yml):
//    web НЕ читает файлы клиента сам — проксирует запрос в изолированный
//    контейнер site-<projectId> (nginx:alpine, своя сеть без БД/хоста,
//    жёсткие лимиты RAM/CPU — см. services/worker + neobrain/DEPLOY_SANDBOX.md).
//    Чужой HTML/JS выполняется НЕ в процессе web, а в отдельном контейнере.
//
//  DEPLOY_SANDBOX_MODE=static (по умолчанию — только локальная разработка
//    без Docker-in-Docker): старое поведение, express.static прямо из тома.
//    ВАЖНО: этот режим не изолирует чужой код от процесса web — не для прода.
// =============================================================================
const http = require("http");
const path = require("path");
const express = require("express");

const MODE = process.env.DEPLOY_SANDBOX_MODE || "static";
const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";
// UUID из Prisma @default(uuid()) — только безопасные символы, никакого "..".
const SAFE_PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/;

function proxyToContainer(req, res, projectId) {
  const options = {
    hostname: `site-${projectId}`, // Docker DNS внутри сети neobrain_sandbox
    port: 80,
    path: req.url || "/",
    method: req.method,
    headers: { ...req.headers, host: `site-${projectId}` },
    timeout: 10_000,
  };
  const proxyReq = http.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
    proxyRes.pipe(res);
  });
  proxyReq.on("timeout", () => proxyReq.destroy(new Error("upstream timeout")));
  proxyReq.on("error", (err) => {
    console.error(`[deploy-proxy] сайт ${projectId} недоступен: ${err.message}`);
    if (!res.headersSent) res.status(502).send("Сайт временно недоступен, попробуйте позже.");
  });
  req.pipe(proxyReq);
}

const router = express.Router();

router.use("/:projectId", (req, res) => {
  const { projectId } = req.params;
  if (!SAFE_PROJECT_ID.test(projectId)) return res.status(404).send("Not found");

  if (MODE === "container") {
    return proxyToContainer(req, res, projectId);
  }
  return express.static(path.join(SITES_ROOT, projectId), { redirect: true })(req, res, () =>
    res.status(404).send("Not found")
  );
});

module.exports = router;
