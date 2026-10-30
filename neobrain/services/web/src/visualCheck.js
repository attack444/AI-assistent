// Визуальная проверка проекта: хост-сервис Playwright делает скриншоты и
// считает переполнение/битые картинки/ошибки консоли. Агент получает метрики,
// пользователь — картинки.
const fs = require("fs/promises");
const path = require("path");
const config = require("./config");
const prisma = require("./db");

const SERVICE = process.env.VISUAL_SERVICE_URL || "http://172.20.0.1:7100";
const SCREENS = () => path.join(config.sitesRoot, ".screens");

async function checkProject(projectId, userId) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ownerId: userId },
    select: { id: true, slug: true, domain: true, published: true },
  });
  if (!project) throw new Error("проект не найден");
  const url = "https://neobrain.site/p/" + project.id + "/";
  const r = await fetch(SERVICE + "/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(45000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "visual service error");
  await fs.mkdir(SCREENS(), { recursive: true }).catch(() => {});
  const views = [];
  for (const v of data.views || []) {
    const kind = v.viewport && v.viewport.name === "mobile" ? "mobile" : "desktop";
    const file = path.join(SCREENS(), project.id + "-" + kind + ".png");
    await fs.writeFile(file, Buffer.from(v.screenshot || "", "base64")).catch(() => {});
    views.push({
      kind,
      metrics: v.metrics,
      errors: v.errors || [],
      failed: v.failed || [],
      image: "/api/projects/" + project.id + "/visual/" + kind + "?t=" + Date.now(),
    });
  }
  return { url, checkedAt: data.checkedAt, views };
}

async function screenshotPath(projectId, kind) {
  const k = kind === "mobile" ? "mobile" : "desktop";
  return path.join(SCREENS(), projectId + "-" + k + ".png");
}

module.exports = { checkProject, screenshotPath };
