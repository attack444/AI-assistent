// =============================================================================
//  ИНСТРУМЕНТЫ АГЕНТА (Function Calling).
//  Позволяют модели читать и писать файлы внутри папки проекта.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { validateCode } = require("./code_validator");

// Проверка, что путь не выходит за пределы projectDir (защита от ../).
function safePath(projectDir, relPath) {
  const resolved = path.resolve(projectDir, relPath);
  if (!resolved.startsWith(path.resolve(projectDir))) {
    throw new Error("Доступ запрещён: путь вне проекта");
  }
  return resolved;
}

async function readFile(projectDir, args) {
  try {
    const filePath = safePath(projectDir, args.path);
    const content = await fs.readFile(filePath, "utf8");
    return { ok: true, content };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function writeFile(projectDir, args) {
  try {
    const filePath = safePath(projectDir, args.path);
    
    // Валидируем код ПЕРЕД записью (используем наш валидатор)
    const ext = args.path.split(".").pop().toLowerCase();
    if (["html", "css", "js", "json"].includes(ext)) {
      const v = validateCode([{ rel: args.path, content: args.content }]);
      if (!v.ok) {
        return { ok: false, error: "Код не прошёл валидацию: " + v.errors.join("; ") };
      }
    }

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, args.content, "utf8");
    return { ok: true, message: "Файл успешно сохранён" };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function listFiles(projectDir, args) {
  try {
    const dirPath = safePath(projectDir, args.path || ".");
    const files = await fs.readdir(dirPath, { withFileTypes: true });
    return {
      ok: true,
      files: files.map(f => ({ name: f.name, isDir: f.isDirectory() }))
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function runTool(toolName, args, projectDir) {
  switch (toolName) {
    case "read_file": return readFile(projectDir, args);
    case "write_file": return writeFile(projectDir, args);
    case "list_files": return listFiles(projectDir, args);
    default: return { ok: false, error: `Инструмент ${toolName} не найден` };
  }
}

module.exports = { runTool };
