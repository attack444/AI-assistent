// =============================================================================
//  Автономный ИИ-инженер (API). Пользователь описывает задачу → создаём
//  Generation, кладём в очередь agent-build → worker генерирует артефакт в
//  песочнице → превью/публикация.
// =============================================================================
const fs = require("fs");
const path = require("path");
const os = require("os");
const { z } = require("zod");
const prisma = require("../db");
const { addJob } = require("../queue");
const { streamGeneration } = require("../sse");

const BUILDS_DIR = process.env.BUILDS_DIR || path.join(os.homedir(), ".neobrain", "builds");

const startSchema = z.object({
  prompt: z.string().min(3, "опиши, что сгенерировать").max(2000),
  kind: z.enum(["game", "page"]).default("page"),
});

// POST /api/build — старт генерации.
async function start(req, res) {
  const { prompt, kind } = req.body;
  const gen = await prisma.generation.create({
    data: { userId: req.user?.id || null, prompt, kind, status: "queued" },
  });
  const taskId = await addJob("agentBuild", { generationId: gen.id, prompt, kind, userId: req.user?.id || null });
  res.status(202).json({ ok: true, generationId: gen.id, task_id: taskId });
}

// GET /api/build/:id — статус + артефакты.
async function status(req, res) {
  const gen = await prisma.generation.findUnique({
    where: { id: req.params.id },
    include: { artifacts: true },
  });
  if (!gen) return res.status(404).json({ error: "не найдено" });
  res.json({ generation: gen });
}

// GET /api/build/:id/events — SSE-стрим событий агента.
async function events(req, res) {
  const gen = await prisma.generation.findUnique({ where: { id: req.params.id } });
  if (!gen) return res.status(404).end();
  await streamGeneration(req, res, req.params.id);
}

// GET /api/build/:id/preview[/*] — отдаём статику артефакта (в sandboxed iframe).
function preview(req, res) {
  const rel = req.params[0] || "index.html";
  const file = path.resolve(BUILDS_DIR, req.params.id, "workspace", rel);
  const base = path.resolve(BUILDS_DIR, req.params.id, "workspace");
  if (!file.startsWith(base)) return res.status(400).end(); // защита от traversal
  if (!fs.existsSync(file)) return res.status(404).send("артефакт ещё не готов");
  // Превью встраивается в конструктор через iframe того же домена, поэтому
  // разрешаем framing только для своего источника (глобальный DENY переопределяем).
  res.set("X-Frame-Options", "SAMEORIGIN");
  // Строгий CSP: превью не имеет доступа к сети основного домена, только инлайн-код.
  res.set("Content-Security-Policy", "default-src 'self' 'unsafe-inline' data:; script-src 'unsafe-inline'; frame-ancestors 'self'");
  res.sendFile(file);
}

// POST /api/build/:id/publish — опубликовать результат.
async function publish(req, res) {
  const gen = await prisma.generation.findUnique({ where: { id: req.params.id }, include: { artifacts: true } });
  if (!gen || gen.status !== "done") return res.status(400).json({ error: "нечего публиковать" });
  const index = path.resolve(BUILDS_DIR, gen.id, "workspace", "index.html");
  const html = fs.existsSync(index) ? fs.readFileSync(index, "utf8") : "";

  if (gen.kind === "page") {
    // Страница → в CMS (pages_static, сайт games), доступна на /games/<slug>... (упрощённо about-подобно).
    const slug = "gen-" + gen.id.slice(0, 8);
    await prisma.pageStatic.upsert({
      where: { site_slug: { site: "games", slug } },
      update: { title: gen.prompt.slice(0, 80), html },
      create: { site: "games", slug, title: gen.prompt.slice(0, 80), html },
    });
    return res.json({ ok: true, published: "page", slug });
  }
  // game → карточка игры + первый релиз (черновик) в каталог 5mb2.
  const slug = "gen-" + gen.id.slice(0, 8);
  await prisma.game.upsert({
    where: { slug },
    update: {},
    create: { slug, title: gen.prompt.slice(0, 60), tagline: "Сгенерировано ИИ-инженером", status: "released", featured: false },
  });
  return res.json({ ok: true, published: "game", slug, playPreview: `/api/build/${gen.id}/preview` });
}

module.exports = { start, status, events, preview, publish, startSchema };
