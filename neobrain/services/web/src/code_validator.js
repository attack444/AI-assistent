// =============================================================================
//  Лёгкий валидатор кода сайта. Без внешних зависимостей.
//
//  Проверяет:
//  - плейсхолдеры («...», «TODO», «lorem ipsum», «заглушка» и т.п.)
//  - HTML: баланс тегов, наличие <html>/<head>/<body>
//  - CSS: баланс фигурных скобок
//  - JS: синтаксис через new Function (только парсинг, без выполнения)
//  - JSON: JSON.parse
// =============================================================================

const PLACEHOLDER_PATTERNS = [
  { re: /\/\*\s*\.\.\.\s*\*\//i, label: "/* ... */" },
  { re: /\/\/\s*\.\.\.\s*$/m, label: "// ..." },
  { re: /<!--\s*\.\.\.\s*-->/i, label: "<!-- ... -->" },
  { re: /(^|\s)\.\.\.(\s|$)/m, label: "..." },
  { re: /\bTODO\b/i, label: "TODO" },
  { re: /\bFIXME\b/i, label: "FIXME" },
  { re: /lorem\s+ipsum/i, label: "lorem ipsum" },
  { re: /остальное\s+аналогично/i, label: "«остальное аналогично»" },
  { re: /здесь\s+будет/i, label: "«здесь будет»" },
  { re: /вставьте\s/i, label: "«вставьте»" },
  { re: /допишите\s/i, label: "«допишите»" },
  { re: /заглушка/i, label: "«заглушка»" },
];

function validatePlaceholders(rel, content) {
  for (const p of PLACEHOLDER_PATTERNS) {
    if (p.re.test(content)) return `${rel}: найден плейсхолдер «${p.label}»`;
  }
  return null;
}

function validateHtml(rel, content) {
  const errors = [];
  const tags = ["html", "head", "body", "div", "section", "main", "header", "footer", "nav", "script", "style", "form"];
  for (const tag of tags) {
    const open = (content.match(new RegExp(`<${tag}[\\s>]`, "gi")) || []).length;
    const close = (content.match(new RegExp(`</${tag}>`, "gi")) || []).length;
    if (open !== close) errors.push(`${rel}: <${tag}>: ${open} открывающих, ${close} закрывающих`);
  }
  if (!/<html[\s>]/i.test(content)) errors.push(`${rel}: нет <html>`);
  if (!/<\/html>/i.test(content)) errors.push(`${rel}: нет </html>`);
  if (!/<body[\s>]/i.test(content)) errors.push(`${rel}: нет <body>`);
  if (!/<\/body>/i.test(content)) errors.push(`${rel}: нет </body>`);
  return errors;
}

function validateCss(rel, content) {
  const open = (content.match(/{/g) || []).length;
  const close = (content.match(/}/g) || []).length;
  return open === close ? [] : [`${rel}: {}: ${open} открывающих, ${close} закрывающих`];
}

function validateJs(rel, content) {
  // Пропускаем ES modules — они не парсятся через new Function.
  if (/^\s*(import\s|export\s)/m.test(content)) return [];
  try {
    // eslint-disable-next-line no-new-func
    new Function(content);
    return [];
  } catch (err) {
    return [`${rel}: синтаксис JS: ${err.message}`];
  }
}

function validateJson(rel, content) {
  try {
    JSON.parse(content);
    return [];
  } catch (err) {
    return [`${rel}: невалидный JSON: ${err.message}`];
  }
}

function validateCode(files) {
  const errors = [];
  for (const f of files || []) {
    const ph = validatePlaceholders(f.rel, f.content);
    if (ph) { errors.push(ph); continue; }
    
    const ext = f.rel.split(".").pop().toLowerCase();
    if (ext === "html" || ext === "htm") errors.push(...validateHtml(f.rel, f.content));
    else if (ext === "css") errors.push(...validateCss(f.rel, f.content));
    else if (ext === "js") errors.push(...validateJs(f.rel, f.content));
    else if (ext === "json") errors.push(...validateJson(f.rel, f.content));
  }
  return { ok: errors.length === 0, errors };
}

module.exports = { validateCode };
