// =============================================================================
//  Verification pipeline: проверяет сгенерированный код агента.
//  Static-проекты: ESLint (JS), html-validate (HTML), code_validator (всё).
//  Dynamic-проекты (если есть package.json с lint/test/typecheck): npm-скрипты.
//  Fallback: если инструмент недоступен — пропускаем, но отмечаем в результате.
// =============================================================================

const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs/promises");
const util = require("util");
const execFileAsync = util.promisify(execFile);
const { validateCode } = require("./code_validator");

const TOOL_PATHS = {
  eslint: "/app/node_modules/.bin/eslint",
  htmlValidate: "/app/node_modules/.bin/html-validate",
  tsc: "/app/node_modules/.bin/tsc",
};

const CONFIG_PATHS = {
  eslint: "/app/src/configs/eslint.config.js",
  htmlValidate: "/app/src/configs/html-validate.json",
};

// Проверяем, доступен ли инструмент.
async function hasTool(toolPath) {
  try {
    await fs.access(toolPath);
    return true;
  } catch {
    return false;
  }
}

// Запуск ESLint на папке проекта.
async function runEslint(projectDir) {
  const ok = await hasTool(TOOL_PATHS.eslint);
  if (!ok) return { tool: "eslint", skipped: true, reason: "not_installed", errors: [] };
  try {
    const { stdout, stderr } = await execFileAsync(
      TOOL_PATHS.eslint,
      [
        "--no-config-lookup",
        "--config", CONFIG_PATHS.eslint,
        "--format", "json",
        "js/", "scripts/",  // стандартные папки; не упадёт если пусто
      ],
      { cwd: projectDir, maxBuffer: 2 * 1024 * 1024, timeout: 15000 }
    ).catch((err) => ({ stdout: err.stdout || "[]", stderr: err.stderr || "" }));
    
    const parsed = JSON.parse(stdout || "[]");
    const errors = [];
    let warnings = 0;
    for (const file of parsed) {
      for (const msg of file.messages || []) {
        if (msg.severity === 2) {
          errors.push({ tool: "eslint", file: path.basename(file.filePath), line: msg.line, rule: msg.ruleId, message: msg.message });
        } else if (msg.severity === 1) {
          warnings++;
        }
      }
    }
    return { tool: "eslint", skipped: false, errors, warnings };
  } catch (err) {
    return { tool: "eslint", skipped: true, reason: err.message.slice(0, 100), errors: [] };
  }
}

// Запуск html-validate на index.html.
async function runHtmlValidate(projectDir) {
  const ok = await hasTool(TOOL_PATHS.htmlValidate);
  if (!ok) return { tool: "html-validate", skipped: true, reason: "not_installed", errors: [] };
  
  const indexPath = path.join(projectDir, "index.html");
  try {
    await fs.access(indexPath);
  } catch {
    return { tool: "html-validate", skipped: true, reason: "no_index_html", errors: [] };
  }
  
  try {
    const { stdout } = await execFileAsync(
      TOOL_PATHS.htmlValidate,
      ["--config", CONFIG_PATHS.htmlValidate, "--formatter", "json", "index.html"],
      { cwd: projectDir, maxBuffer: 1024 * 1024, timeout: 10000 }
    ).catch((err) => ({ stdout: err.stdout || "[]" }));
    
    const parsed = JSON.parse(stdout || "[]");
    const errors = [];
    for (const file of parsed) {
      for (const msg of file.messages || []) {
        if (msg.severity === 2) {
          errors.push({ tool: "html-validate", file: "index.html", line: msg.line, rule: msg.ruleId, message: msg.message });
        }
      }
    }
    return { tool: "html-validate", skipped: false, errors };
  } catch (err) {
    return { tool: "html-validate", skipped: true, reason: err.message.slice(0, 100), errors: [] };
  }
}

// Fallback: наш лёгкий валидатор (плейсхолдеры, парность тегов).
async function runCodeValidator(projectDir) {
  try {
    const files = [];
    const walk = async (dir) => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        if (e.name === "node_modules") continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full);
        else {
          const rel = path.relative(projectDir, full).replace(/\\/g, "/");
          if (/\.(html?|css|js|mjs|json)$/i.test(e.name)) {
            const content = await fs.readFile(full, "utf8");
            files.push({ rel, content });
          }
        }
      }
    };
    await walk(projectDir);
    const result = validateCode(files);
    return {
      tool: "code_validator",
      skipped: false,
      errors: result.errors.map((e) => ({ tool: "code_validator", message: e })),
    };
  } catch (err) {
    return { tool: "code_validator", skipped: true, reason: err.message, errors: [] };
  }
}

/**
 * Полная проверка проекта.
 * @param {string} projectDir — абсолютный путь к папке проекта
 * @returns {{ok: boolean, errors: Array, tools: Array}}
 */
async function verifyProject(projectDir) {
  const results = await Promise.all([
    runEslint(projectDir),
    runHtmlValidate(projectDir),
    runCodeValidator(projectDir),
  ]);
  
  const allErrors = results.flatMap((r) => r.errors || []);
  const tools = results.map((r) => ({
    name: r.tool,
    skipped: r.skipped,
    reason: r.reason,
    errors: r.errors?.length || 0,
    warnings: r.warnings || 0,
  }));
  
  return {
    ok: allErrors.length === 0,
    errors: allErrors.slice(0, 20), // ограничиваем ответ
    totalErrors: allErrors.length,
    tools,
  };
}

module.exports = { verifyProject };
