// =============================================================================
//  ИНСТРУМЕНТЫ АГЕНТА (Function Calling).
//  Позволяют модели читать и писать файлы внутри папки проекта.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { validateCode } = require("./code_validator");
const { execFile } = require("child_process");
const util = require("util");
const execFileAsync = util.promisify(execFile);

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


async function searchFiles(projectDir, args) {
  try {
    const query = args.query;
    if (!query) return { ok: false, error: "Не указан query для поиска" };
    
    // BusyBox grep в Alpine не знает --exclude-dir. Ищем по всему,
    // затем фильтруем node_modules/.git в JS (проекты маленькие — быстро).
    const { stdout } = await execFileAsync("grep", ["-rn", query, "."], {
      cwd: projectDir,
      maxBuffer: 5 * 1024 * 1024,
    });

    const lines = stdout
      .split("\n")
      .filter((l) => l && !l.startsWith("./node_modules/") && !l.startsWith("./.git/") && !l.startsWith("node_modules/") && !l.startsWith(".git/"));

    if (lines.length === 0) return { ok: true, results: "Ничего не найдено" };
    return { ok: true, results: lines.join("\n").slice(0, 5000) };
  } catch (err) {
    if (err.code === 1) return { ok: true, results: "Ничего не найдено" }; // grep exit code 1 = no matches
    return { ok: false, error: err.message };
  }
}

async function editFile(projectDir, args) {
  try {
    const filePath = safePath(projectDir, args.path);
    let content = await fs.readFile(filePath, "utf8");
    
    if (!content.includes(args.old_string)) {
      return { ok: false, error: "Строка old_string не найдена в файле. Убедитесь, что она совпадает точь-в-точь (включая пробелы)." };
    }
    
    content = content.replace(args.old_string, args.new_string);
    
    // Валидируем после правки
    const ext = args.path.split(".").pop().toLowerCase();
    if (["html", "css", "js", "json"].includes(ext)) {
      const v = validateCode([{ rel: args.path, content }]);
      if (!v.ok) return { ok: false, error: "Код не прошёл валидацию после правки: " + v.errors.join("; ") };
    }
    
    await fs.writeFile(filePath, content, "utf8");
    return { ok: true, message: "Файл успешно отредактирован" };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function runTool(toolName, args, projectDir) {
  switch (toolName) {
    case "read_file": return readFile(projectDir, args);
    case "write_file": return writeFile(projectDir, args);
    case "list_files": return listFiles(projectDir, args);
    case "search_files": return searchFiles(projectDir, args);
    case "edit_file": return editFile(projectDir, args);
    default: return { ok: false, error: `Инструмент ${toolName} не найден` };
  }
}

module.exports = { runTool };
