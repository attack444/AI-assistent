// =============================================================================
//  codeValidator.js — базовый линтинг перед тем, как сгенерированный сайт
//  уедет в изолированный Sandbox-контейнер (см. index.js::launchSandboxContainer).
//
//  .js/.jsx/.mjs/.cjs/.ts/.tsx → реальный ESLint (только критические parse
//      error, ни одного стилевого правила — см. rules:{} ниже).
//  .html/.htm → собственный валидатор структуры (стек тегов): непарные/
//      незакрытые/несовпадающие теги.
//  .css       → postcss.parse() — настоящий CSS-парсер, бросает
//      CssSyntaxError на реально сломанном CSS.
//
//  validateAndFix(filename, content, askAi) — если невалиден и передан
//  askAi(prompt) -> Promise<string>, до 3 раз отправляет код обратно в ИИ
//  с промптом "В коде ошибка [...], исправь её". Если так и не стал
//  валидным — {ok:false}, деплой этого файла НЕЛЬЗЯ пускать в Sandbox.
// =============================================================================
const { ESLint } = require("eslint");
const postcss = require("postcss");

const JS_EXTS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"]);
const HTML_EXTS = new Set([".html", ".htm"]);
const CSS_EXTS = new Set([".css"]);

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

function extOf(filename) {
  const i = filename.lastIndexOf(".");
  return i === -1 ? "" : filename.slice(i).toLowerCase();
}

// --- JS/JSX/TS/TSX: реальный ESLint, только fatal parse-ошибки -------------
async function lintJs(content, filename) {
  const eslint = new ESLint({
    cwd: require("path").dirname(require("path").resolve(filename)),
    overrideConfigFile: true,
    overrideConfig: {
      files: ["**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs", "**/*.ts", "**/*.tsx"],
      languageOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      rules: {},
    },
  });
  let results;
  try {
    results = await eslint.lintText(content, { filePath: filename });
  } catch (err) {
    return { valid: false, errors: [String(err.message || err)] };
  }
  const messages = (results[0] && results[0].messages) || [];
  const ignored = messages.find((m) => m.ruleId === null && /file ignored/i.test(m.message || ""));
  if (ignored) return { valid: false, errors: [`codeValidator внутренняя ошибка: ${ignored.message}`] };
  const fatal = messages.filter((m) => m.fatal || m.severity === 2);
  return { valid: fatal.length === 0, errors: fatal.map((m) => `строка ${m.line}:${m.column} — ${m.message}`) };
}

// --- HTML: свой валидатор структуры (стек тегов) ----------------------------
const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*)?)\/?>/g;

function lintHtml(content) {
  const stack = [];
  const errors = [];
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(content)) !== null) {
    const full = m[0];
    const tag = m[1].toLowerCase();
    const isClosing = full.startsWith("</");
    const isSelfClosing = full.endsWith("/>") || VOID_TAGS.has(tag);
    const line = content.slice(0, m.index).split("\n").length;
    if (isClosing) {
      if (!stack.length) {
        errors.push(`строка ${line}: закрывающий тег </${tag}> без открывающего`);
        continue;
      }
      if (stack[stack.length - 1].tag === tag) {
        stack.pop();
        continue;
      }
      const idx = stack.map((s) => s.tag).lastIndexOf(tag);
      if (idx === -1) {
        errors.push(`строка ${line}: закрывающий тег </${tag}> не соответствует ни одному открытому`);
        continue;
      }
      for (const unclosed of stack.slice(idx + 1)) {
        errors.push(`строка ${unclosed.line}: тег <${unclosed.tag}> не закрыт (пропущен </${unclosed.tag}>)`);
      }
      stack.length = idx;
    } else if (!isSelfClosing) {
      stack.push({ tag, line });
    }
  }
  for (const unclosed of stack) {
    errors.push(`строка ${unclosed.line}: тег <${unclosed.tag}> так и не закрыт до конца файла`);
  }
  return { valid: errors.length === 0, errors };
}

// --- CSS: postcss.parse() — настоящий CSS-парсер ----------------------------
function lintCss(content) {
  try {
    postcss.parse(content);
    return { valid: true, errors: [] };
  } catch (err) {
    if (err.name === "CssSyntaxError") {
      return { valid: false, errors: [`строка ${err.line}:${err.column} — ${err.reason}`] };
    }
    return { valid: true, errors: [] }; // не CSS-специфичная ошибка парсера — fail-open
  }
}

async function lintCode(filename, content) {
  const ext = extOf(filename);
  if (JS_EXTS.has(ext)) return lintJs(content, filename);
  if (HTML_EXTS.has(ext)) return lintHtml(content);
  if (CSS_EXTS.has(ext)) return lintCss(content);
  return { valid: true, errors: [] };
}

function isLintable(filename) {
  const ext = extOf(filename);
  return JS_EXTS.has(ext) || HTML_EXTS.has(ext) || CSS_EXTS.has(ext);
}

function fixPrompt(brokenCode, error) {
  return (
    `В коде ошибка: ${error}\n\n` +
    "Исправь её. Верни ТОЛЬКО полный исправленный код файла целиком, " +
    "без пояснений, без markdown-обрамления в ```.\n\n" +
    `Код с ошибкой:\n${brokenCode}`
  );
}

function stripCodeFences(text) {
  const t = (text || "").trim();
  if (!t.startsWith("```")) return t;
  const lines = t.split("\n");
  if (lines[0].startsWith("```")) lines.shift();
  if (lines.length && lines[lines.length - 1].trim() === "```") lines.pop();
  return lines.join("\n").trim() || t;
}

// askAi: async (prompt) => string — один запрос к LLM (см. callGateway в index.js).
async function validateAndFix(filename, content, askAi, maxAttempts = 3) {
  if (!isLintable(filename)) return { ok: true, content, attempts: 0, error: null };

  let current = content;
  let lastError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = await lintCode(filename, current);
    if (result.valid) return { ok: true, content: current, attempts: attempt - 1, error: null };
    lastError = result.errors.join("; ") || "неизвестная синтаксическая ошибка";
    if (attempt === maxAttempts || !askAi) {
      return { ok: false, content: null, attempts: attempt, error: lastError };
    }
    try {
      const fixed = await askAi(fixPrompt(current, lastError));
      current = stripCodeFences(fixed) || current;
    } catch (err) {
      return { ok: false, content: null, attempts: attempt, error: `${lastError} (не удалось запросить исправление у ИИ: ${err.message})` };
    }
  }
  return { ok: false, content: null, attempts: maxAttempts, error: lastError };
}

module.exports = { lintCode, isLintable, validateAndFix };
