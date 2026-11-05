// =============================================================================
//  ФАЙЛЫ ПРОЕКТА (для IDE): список, чтение, запись.
//  Каждый проект живёт в своей папке SITES_ROOT/<projectId> — ту же папку
//  worker клонирует/обновляет при деплое (git clone --depth 1 repoUrl, см.
//  services/worker/src/index.js), поэтому IDE всегда видит актуальный код.
//
//  Безопасность:
//   - доступ только к проектам текущего пользователя (ownerId = req.user.id);
//   - safeJoin() не даёт выйти за пределы папки проекта (../../etc/passwd и т.п.);
//   - лимит размера файла 2 МБ (и на чтение, и на запись).
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { z } = require("zod");
const prisma = require("../db");
const config = require("../config");
const { safeJoin, safeJoinReal, isSensitivePath } = require("../utils/safePath");
const { dirSize } = require("../utils/dirSize");
const access = require("../utils/workspaceAccess");

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_PROJECT_BYTES = 50 * 1024 * 1024;
const MAX_PATH_BYTES = 1024;

const pathSchema = z
  .string()
  .min(1)
  .max(500)
  .refine((value) => Buffer.byteLength(value, "utf8") <= MAX_PATH_BYTES, {
    message: `путь длиннее ${MAX_PATH_BYTES} байт`,
  })
  .refine((value) => !value.includes("\0"), { message: "NUL-символ в пути запрещён" });

const contentSchema = z
  .string()
  .max(MAX_FILE_BYTES)
  .refine((value) => Buffer.byteLength(value, "utf8") <= MAX_FILE_BYTES, {
    message: `файл больше ${MAX_FILE_BYTES} байт`,
  });

const writeSchema = z.object({
  path: pathSchema,
  content: contentSchema,
}).strict();

const readQuerySchema = z.object({ path: pathSchema });

function projectDir(projectId) {
  return path.join(config.sitesRoot, projectId);
}

// Гарантирует, что итоговый путь остаётся внутри root (защита от path traversal
// и выхода через symlink). Оригинальная safeJoin — в ../utils/safePath.

async function loadOwnedProject(req, res, minRole = "viewer") {
  const project = await access.roleForProject(req.params.id, req.user.id);
  if (!project || !access.atLeast(project.role, minRole)) {
    res.status(project ? 403 : 404).json({ error: project ? "нет прав" : "проект не найден" });
    return null;
  }
  return project;
}

async function walk(dir, root) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nodes = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git") continue; // история git — не часть редактируемых файлов
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join("/");
    if (isSensitivePath(rel)) continue; // .env/ключи не показываем в IDE
    if (entry.isDirectory()) {
      nodes.push({ id: rel, name: entry.name, type: "folder", children: await walk(full, root) });
    } else {
      nodes.push({ id: rel, name: entry.name, type: "file" });
    }
  }
  return nodes;
}

// GET /api/projects/:id/files — дерево файлов проекта.
async function listFiles(req, res) {
  const project = await loadOwnedProject(req, res);
  if (!project) return;
  const root = projectDir(project.id);
  try {
    await fs.mkdir(root, { recursive: true });
    const tree = await walk(root, root);
    res.json({ projectId: project.id, name: project.name, tree, empty: tree.length === 0 });
  } catch (err) {
    res.status(500).json({ error: `не удалось прочитать файлы проекта: ${err.message}` });
  }
}

// GET /api/projects/:id/file?path=src/app/page.tsx — содержимое одного файла.
async function readFile(req, res) {
  const project = await loadOwnedProject(req, res);
  if (!project) return;
  const parsed = readQuerySchema.safeParse({ path: req.query.path });
  if (!parsed.success) {
    return res.status(400).json({ error: "неверный path", details: parsed.error.issues.map((i) => i.message) });
  }
  const relPath = parsed.data.path;

  try {
    const target = await safeJoinReal(projectDir(project.id), relPath);
    const stat = await fs.stat(target);
    if (!stat.isFile()) return res.status(400).json({ error: "путь не является файлом" });
    if (stat.size > MAX_FILE_BYTES) {
      return res.status(413).json({ error: "файл слишком большой (>2 МБ) для редактора" });
    }
    const content = await fs.readFile(target, "utf8");
    res.json({ path: relPath, content });
  } catch (err) {
    if (err.code === "ENOENT") return res.status(404).json({ error: "файл не найден" });
    res.status(err.status || 400).json({ error: err.message });
  }
}

// PUT /api/projects/:id/file — сохранить файл (создаёт, если не существовал).
async function writeFile(req, res) {
  const project = await loadOwnedProject(req, res, "editor");
  if (!project) return;
  const parsed = writeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "неверные данные файла", details: parsed.error.issues.map((i) => i.message) });
  }
  const { path: relPath, content } = parsed.data;
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes > MAX_FILE_BYTES) {
    return res.status(413).json({ error: `файл больше ${MAX_FILE_BYTES} байт` });
  }

  try {
    // 2026-10-25: гарантировать корень проекта до safeJoinReal (realpath(root) падал на ENOENT)
    await fs.mkdir(projectDir(project.id), { recursive: true });
    const target = await safeJoinReal(projectDir(project.id), relPath);
    // Защита от заполнения диска множеством мелких файлов: общий лимит
    // проекта 50 МБ (совпадает с лимитом Git-импорта).
    const existing = await fs.stat(target).then((s) => (s.isFile() ? s.size : 0)).catch(() => 0);
    const current = await dirSize(projectDir(project.id));
    if (current - existing + bytes > MAX_PROJECT_BYTES) {
      return res.status(413).json({ error: "проект превысит лимит 50 МБ" });
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
    res.json({ ok: true, path: relPath, bytes });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
}

module.exports = { listFiles, readFile, writeFile, writeSchema };
