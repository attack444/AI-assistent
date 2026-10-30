// Компактный снимок проекта для агента: дерево файлов + ключевые исходники.
// Раньше агент видел только git diff (после автокоммита он пустой) и шёл
// читать файлы вслепую. Теперь у него сразу есть структура и основные файлы.
const fs = require("fs/promises");
const path = require("path");

const SKIP = new Set([".git", "node_modules", ".next", "dist", "build", ".cache"]);
const KEY_RE = /(^|\/)(index\.html?|.*\.html?|.*\.css|.*\.js|.*\.json|.*\.md|.*\.txt|.*\.svg)$/i;
const MAX_FILES = 200;
const MAX_TOTAL_CHARS = 70000;

async function walk(dir, root, out) {
  if (out.length >= MAX_FILES) return;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, root, out);
    else if (e.isFile()) {
      const rel = path.relative(root, full).replace(/\\/g, "/");
      const st = await fs.stat(full).catch(() => null);
      out.push({ rel, size: st ? st.size : 0 });
    }
  }
}

async function buildProjectContext(projectDir) {
  if (!projectDir) return "";
  try {
    const files = [];
    await walk(projectDir, projectDir, files);
    const tree = files.map((f) => `${f.rel} (${Math.ceil(f.size / 1024)} КБ)`).join("\n");
    let budget = MAX_TOTAL_CHARS;
    const parts = [];
    // Сначала главная, затем остальные HTML/CSS/JS.
    const ordered = files
      .filter((f) => KEY_RE.test(f.rel))
      .sort((a, b) => {
        const ai = /(^|\/)index\.html?$/i.test(a.rel) ? -1 : 0;
        const bi = /(^|\/)index\.html?$/i.test(b.rel) ? -1 : 0;
        return ai - bi || a.rel.localeCompare(b.rel);
      });
    for (const f of ordered) {
      if (budget <= 0) break;
      const full = path.join(projectDir, f.rel);
      const content = await fs.readFile(full, "utf8").catch(() => null);
      if (content == null) continue;
      const snippet = content.slice(0, Math.min(content.length, Math.min(18000, budget)));
      parts.push(`--- ${f.rel} ---\n${snippet}${content.length > snippet.length ? "\n…(файл сокращён)" : ""}`);
      budget -= snippet.length;
    }
    return `ДЕРЕВО ПРОЕКТА:\n${tree || "(пусто)"}\n\nКЛЮЧЕВЫЕ ФАЙЛЫ:\n${parts.join("\n\n") || "(нет)"}`;
  } catch (e) {
    return "";
  }
}

module.exports = { buildProjectContext };
