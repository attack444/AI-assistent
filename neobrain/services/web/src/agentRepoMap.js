// =============================================================================
//  Repo map для агента (идея Aider/OpenHands, без внешних зависимостей).
//
//  Вместо «снимка» до 70 КБ, который дорого стоит и размывает внимание модели:
//    - дерево файлов с размерами и символами (функции/классы);
//    - лексический рейтинг по инструкции (путь + символы + совпадения);
//    - сниппеты только 2 самых релевантных файлов в пределах 12 КБ.
//  Остальное модель читает через read_file/search_files по мере необходимости.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { isSensitivePath } = require("./utils/safePath");

const SKIP = new Set([".git", "node_modules", ".next", "dist", "build", ".cache", ".turbo", "coverage"]);
const TEXT_EXT = new Set([
  ".html", ".htm", ".css", ".scss", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx",
  ".json", ".md", ".txt", ".py", ".sql", ".yml", ".yaml", ".sh", ".prisma", ".env",
]);
const MAX_FILES = 400;
const MAX_FILE_BYTES = 200_000;
const MAX_HEAD_CHARS = 20_000;
const MAX_MAP_CHARS = 12_000;
const MAX_SNIPPET_CHARS = 3_500;
const MAX_SNIPPETS = 2;

function tokenize(text) {
  return Array.from(new Set(
    String(text || "")
      .toLowerCase()
      .split(/[^a-zа-я0-9_$.-]+/i)
      .filter((w) => w.length >= 3 && !["для", "как", "что", "это", "the", "and", "with", "from"].includes(w))
  )).slice(0, 40);
}

function extOf(rel) {
  return path.extname(rel).toLowerCase();
}

function extractSymbols(rel, head) {
  const ext = extOf(rel);
  const out = [];
  const add = (name, index) => {
    if (!name || out.length >= 10) return;
    if (!out.some((s) => s.name === name)) {
      out.push({ name, line: index + 1 });
    }
  };
  const lines = head.split("\n");
  if ([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"].includes(ext)) {
    const re = [
      /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
      /(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/g,
      /(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>)/g,
    ];
    for (let i = 0; i < lines.length; i++) {
      for (const r of re) {
        r.lastIndex = 0;
        const m = r.exec(lines[i]);
        if (m) add(m[1], i);
      }
    }
  } else if (ext === ".py") {
    for (let i = 0; i < lines.length; i++) {
      const m = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/.exec(lines[i]);
      if (m) add(m[1], i);
    }
  } else if ([".css", ".scss"].includes(ext)) {
    const re = /\.([a-z][\w-]{1,40})\s*\{/gi;
    let m;
    while ((m = re.exec(head)) && out.length < 8) add(m[1], head.slice(0, m.index).split("\n").length - 1);
  }
  return out;
}

async function walk(dir, root, out) {
  if (out.length >= MAX_FILES) return;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (SKIP.has(e.name)) continue;
    const relForSecret = path.relative(root, path.join(dir, e.name)).replace(/\\/g, "/");
    if (isSensitivePath(relForSecret)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      await walk(full, root, out);
      continue;
    }
    if (!e.isFile()) continue;
    const rel = path.relative(root, full).replace(/\\/g, "/");
    const st = await fs.stat(full).catch(() => null);
    const size = st ? st.size : 0;
    const ext = extOf(rel);
    let head = "";
    if (TEXT_EXT.has(ext) && size <= MAX_FILE_BYTES) {
      head = await fs.readFile(full, "utf8").then((s) => s.slice(0, MAX_HEAD_CHARS)).catch(() => "");
    }
    out.push({ rel, size, head, symbols: extractSymbols(rel, head) });
  }
}

function scoreFile(file, tokens) {
  const rel = file.rel.toLowerCase();
  const head = file.head.toLowerCase();
  let score = 0;
  for (const t of tokens) {
    if (rel.includes(t)) score += 8;
    if (file.symbols.some((s) => s.name.toLowerCase().includes(t))) score += 6;
    if (head.includes(t)) score += 2;
  }
  if (/(^|\/)index\.html?$/.test(rel)) score += 8;
  if (/(^|\/)(package\.json|readme\.md|prisma\/schema\.prisma)$/.test(rel)) score += 5;
  if (/(^|\/)(routes|controllers|src\/routes|src\/controllers)\//.test(rel)) score += 3;
  return score;
}

async function buildRepoMap(dir, instruction = "") {
  if (!dir) return "";
  try {
    const files = [];
    await walk(dir, dir, files);
    if (!files.length) return "ФАЙЛОВ В ПРОЕКТЕ НЕТ.";

    const tokens = tokenize(instruction);
    const ranked = files
      .map((f) => ({ ...f, score: scoreFile(f, tokens) }))
      .sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));

    const symbolLine = (f) =>
      f.symbols.length ? ` — ${f.symbols.slice(0, 6).map((s) => `${s.name}@${s.line}`).join(", ")}` : "";
    const tree = files
      .slice()
      .sort((a, b) => a.rel.localeCompare(b.rel))
      .map((f) => `${f.rel} (${Math.max(1, Math.ceil(f.size / 1024))}K)${symbolLine(f)}`)
      .join("\n")
      .slice(0, Math.floor(MAX_MAP_CHARS * 0.6));

    const chosen = ranked.filter((f) => f.score > 0 && TEXT_EXT.has(extOf(f.rel))).slice(0, MAX_SNIPPETS);
    const snippets = [];
    for (const f of chosen) {
      const full = path.join(dir, f.rel);
      const content = await fs.readFile(full, "utf8").catch(() => "");
      if (!content) continue;
      const snippet = content.slice(0, MAX_SNIPPET_CHARS);
      snippets.push(`--- ${f.rel} ---\n${snippet}${content.length > snippet.length ? "\n…(файл сокращён)" : ""}`);
    }

    const header = `REPO MAP: ${files.length} файлов, показаны самые релевантные.\n\nДЕРЕВО:\n`;
    const key = snippets.length ? "\n\nКЛЮЧЕВЫЕ ФАЙЛЫ:\n" + snippets.join("\n\n") : "";
    return (header + tree + key).slice(0, MAX_MAP_CHARS);
  } catch (e) {
    return "";
  }
}

module.exports = { buildRepoMap, tokenize, extractSymbols, MAX_MAP_CHARS, MAX_SNIPPETS };
