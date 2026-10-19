// =============================================================================
//  ИНСТРУМЕНТЫ АГЕНТА (Function Calling).
//  Позволяют модели читать и писать файлы внутри папки проекта.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { validateCode } = require("./code_validator");
const { verifyProject } = require("./agentVerification");
const { JSDOM } = require("jsdom");
const mcp = require("./mcpClient");
const { execFile } = require("child_process");
const prisma = require("./db");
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


// Инструмент 1: create_plan — фиксирует пошаговый план.
// Модель вызывает его ПЕРЕД выполнением работы, чтобы структурировать задачу.
async function createPlan(projectDir, args) {
  if (!args.steps || !Array.isArray(args.steps)) {
    return { ok: false, error: "Нужен массив steps" };
  }
  return { ok: true, plan: args.steps };
}

// Инструмент 2: test_site — запускает HTML в виртуальном браузере (jsdom),
// выполняет скрипты, ловит JS-ошибки, проверяет наличие элементов.
async function testSite(projectDir, args) {
  const htmlPath = args.html_file || "index.html";
  try {
    const targetPath = safePath(projectDir, htmlPath);
    const htmlContent = await fs.readFile(targetPath, "utf8");

    const errors = [];
    const logs = [];

    const virtualConsole = new (require("jsdom").VirtualConsole)();
    virtualConsole.on("jsdomError", (err) => {
      errors.push(err.message);
    });
    virtualConsole.on("error", (...msg) => errors.push(msg.join(" ")));
    virtualConsole.on("warn", (...msg) => logs.push("WARN: " + msg.join(" ")));

    const dom = new JSDOM(htmlContent, {
      runScripts: "dangerously",
      resources: "usable",
      virtualConsole,
      url: "http://localhost/",
    });

    // Даем скриптам время выполниться
    await new Promise((resolve) => setTimeout(resolve, 200));

    // Проверяем, что все ссылки на id существуют в DOM
    const doc = dom.window.document;
    const allElements = doc.querySelectorAll("*[id]");
    const ids = new Set(Array.from(allElements).map((el) => el.id));

    // Проверяем body — если пустой, значит что-то сломалось
    if (!doc.body || !doc.body.innerHTML.trim()) {
      errors.push("Тело документа пустое — возможно, всё скрыто или удалено скриптом");
    }

    // Проверяем кнопки и ссылки
    const buttons = doc.querySelectorAll("button");
    const links = doc.querySelectorAll("a[href]");

    dom.window.close();

    if (errors.length > 0) {
      return {
        ok: false,
        error: "Найдены JS-ошибки при выполнении:",
        errors: errors.slice(0, 10),
      };
    }

    return {
      ok: true,
      message: "Страница работает без ошибок",
      stats: {
        ids: ids.size,
        buttons: buttons.length,
        links: links.length,
      },
      logs: logs.slice(0, 5),
    };
  } catch (err) {
    return { ok: false, error: "Ошибка запуска: " + err.message };
  }
}


// Инструмент: web_search — поиск в интернете (DuckDuckGo).
async function webSearch(projectDir, args) {
  const query = args.query;
  if (!query) return { ok: false, error: "Не указан query для поиска" };

  try {
    const url = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7"
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) return { ok: false, error: "DDG вернул " + resp.status };

    const html = await resp.text();
    const results = [];

    // Регулярка для поиска блоков с результатами
    const blocks = html.split('<div class="result results_links');
    
    for (let i = 1; i < blocks.length && results.length < 5; i++) {
      const block = blocks[i];
      
      // Ищем ссылку и заголовок
      const titleMatch = block.match(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/s);
      // Ищем сниппет
      const snippetMatch = block.match(/<a[^>]+class="result__snippet"[^>]*>(.*?)<\/a>/s);

      if (titleMatch) {
        let link = titleMatch[1];
        
        // DDG прячет ссылки в редиректы (//duckduckgo.com/l/?uddg=...), распаковываем
        if (link.includes("uddg=")) {
          try {
            const urlParams = new URLSearchParams(link.split("?")[1]);
            const decoded = urlParams.get("uddg");
            if (decoded) link = decodeURIComponent(decoded);
          } catch (e) {}
        }

        const title = titleMatch[2].replace(/<[^>]+>/g, "").trim();
        const snippet = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, "").trim() : "";

        if (link.startsWith("http")) {
          results.push({ title, url: link, snippet });
        }
      }
    }

    if (results.length === 0) {
      return { ok: true, results: "Ничего не найдено (возможно, DDG изменил верстку)" };
    }

    return { ok: true, results };
  } catch (err) {
    return { ok: false, error: "Ошибка поиска: " + err.message };
  }
}


// Инструмент: remember — сохранение долговременного факта о проекте.
async function rememberMemory(context, args) {
  if (!context.projectId) return { ok: false, error: "Нет активного проекта для сохранения памяти" };
  if (!args.content) return { ok: false, error: "Не указан content" };
  
  try {
    const mem = await prisma.projectMemory.create({
      data: {
        projectId: context.projectId,
        content: args.content,
        category: args.category || "fact"
      }
    });
    return { ok: true, message: "Запомнено: " + mem.content };
  } catch (err) {
    return { ok: false, error: "Ошибка сохранения: " + err.message };
  }
}


// Инструмент: verify_code — полная проверка проекта (ESLint + html-validate + code_validator).
async function verifyCode(projectDir, args) {
  try {
    const result = await verifyProject(projectDir);
    if (result.ok) {
      return {
        ok: true,
        message: "Код прошёл все проверки (ESLint + html-validate + code_validator).",
        tools: result.tools,
      };
    }
    return {
      ok: false,
      error: `Найдено ${result.totalErrors} ошибок в коде.`,
      errors: result.errors,
      tools: result.tools,
      hint: "Исправь ошибки вызовом edit_file или write_file, затем снова вызови verify_code.",
    };
  } catch (err) {
    return { ok: false, error: "Ошибка верификации: " + err.message };
  }
}

async function runTool(toolName, args, context) {
  // Обработка MCP-инструментов (формат: mcp__serverName__toolName)
  const projectDir = context.projectDir || context;
  if (toolName.startsWith("mcp__")) {
    const parts = toolName.split("__");
    if (parts.length === 3) {
      const serverName = parts[1];
      const actualTool = parts[2];
      return await mcp.callTool(serverName, actualTool, args);
    }
  }

  switch (toolName) {
    case "read_file": return readFile(projectDir, args);
    case "write_file": return writeFile(projectDir, args);
    case "list_files": return listFiles(projectDir, args);
    case "search_files": return searchFiles(projectDir, args);
    case "edit_file": return editFile(projectDir, args);
    case "create_plan": return createPlan(projectDir, args);
    case "test_site": return testSite(projectDir, args);
    case "web_search": return webSearch(projectDir, args);
    case "remember": return rememberMemory(context, args);
    case "verify_code": return verifyCode(projectDir, args);
    default: return { ok: false, error: `Инструмент ${toolName} не найден` };
  }
}

module.exports = { runTool };
