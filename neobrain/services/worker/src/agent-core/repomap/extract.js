// =============================================================================
//  Извлечение символов (паттерн Aider, шаг 1).
//  Возвращаем "теги": {file, name, kind: 'def'|'ref', line}.
//
//  Здесь — лёгкие extractor'ы на регулярках для js/html/css (без нативных
//  зависимостей, чтобы работало везде и тестировалось без сети). Интерфейс
//  пригоден для замены на tree-sitter: extractors[ext](code) -> tags[].
// =============================================================================

const JS_KEYWORDS = new Set([
  "if","for","while","switch","catch","function","return","typeof","new","await",
  "const","let","var","class","else","do","try","in","of","case","void","this",
  "super","yield","import","export","default","true","false","null","undefined",
]);

// Номер строки по индексу символа.
function lineAt(code, idx) {
  return code.slice(0, idx).split("\n").length;
}

// JavaScript: определения (функции/классы/const-функции) и ссылки (вызовы).
function extractJs(code, file) {
  const tags = [];
  const defRe = [
    /\bfunction\s+([A-Za-z_$][\w$]*)/g,
    /\bclass\s+([A-Za-z_$][\w$]*)/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g,
  ];
  for (const re of defRe) {
    let m;
    while ((m = re.exec(code))) tags.push({ file, name: m[1], kind: "def", line: lineAt(code, m.index) });
  }
  // Ссылки: вызовы вида name( — кроме определений и ключевых слов.
  const defNames = new Set(tags.filter((t) => t.kind === "def").map((t) => t.name));
  const callRe = /\b([A-Za-z_$][\w$]*)\s*\(/g;
  let c;
  while ((c = callRe.exec(code))) {
    const name = c[1];
    if (JS_KEYWORDS.has(name)) continue;
    tags.push({ file, name, kind: "ref", line: lineAt(code, c.index), local: defNames.has(name) });
  }
  return tags;
}

// HTML: id элементов (def), ссылки на файлы (script/link) и инлайн-JS.
function extractHtml(code, file) {
  const tags = [];
  let m;
  const idRe = /\bid=["']([^"']+)["']/g;
  while ((m = idRe.exec(code))) tags.push({ file, name: m[1], kind: "def", line: lineAt(code, m.index) });

  // Ссылки на файлы — сильный сигнал зависимости.
  const fileRefRe = /(?:src|href)=["']([^"']+\.(?:js|css))["']/g;
  while ((m = fileRefRe.exec(code))) tags.push({ file, name: m[1], kind: "fileref", line: lineAt(code, m.index) });

  // Инлайн-скрипты.
  const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = scriptRe.exec(code))) {
    const base = lineAt(code, m.index) - 1;
    for (const t of extractJs(m[1], file)) tags.push({ ...t, line: t.line + base });
  }
  return tags;
}

// CSS: селекторы-классы и id как определения.
function extractCss(code, file) {
  const tags = [];
  let m;
  const re = /([.#])([A-Za-z_-][\w-]*)/g;
  while ((m = re.exec(code))) tags.push({ file, name: m[2], kind: "def", line: lineAt(code, m.index) });
  return tags;
}

function extract(file, content) {
  const ext = (file.split(".").pop() || "").toLowerCase();
  if (ext === "js" || ext === "mjs" || ext === "ts") return extractJs(content, file);
  if (ext === "html" || ext === "htm") return extractHtml(content, file);
  if (ext === "css") return extractCss(content, file);
  return [];
}

module.exports = { extract, extractJs, extractHtml, extractCss };
