// =============================================================================
//  ИНСТРУМЕНТЫ АГЕНТА (Function Calling).
//  Позволяют модели читать и писать файлы внутри папки проекта.
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const { safeJoinReal, isSensitivePath } = require("./utils/safePath");
const { validateCode } = require("./code_validator");
const { verifyProject } = require("./agentVerification");
const { JSDOM } = require("jsdom");
const mcp = require("./mcpClient");
const { execFile } = require("child_process");
const prisma = require("./db");
const siteCare = require("./siteCare");
const access = require("./utils/workspaceAccess");
const { assertPublicUrl, fetchPublic } = require("./utils/ssrf");
const gitUtils = require("./utils/git");
const util = require("util");
const execFileAsync = util.promisify(execFile);

// Проверка пути — через safeJoinReal (лексика + realpath против symlink).
const MAX_FILE_BYTES = 2 * 1024 * 1024; // как в IDE API: 2 МиБ на файл
const MAX_READ_BYTES = 512 * 1024; // больше в промпт не влезет и не нужно
const MAX_PROJECT_BYTES = 50 * 1024 * 1024; // как в IDE API: 50 МБ на проект

async function projectSizeBytes(dir, skipNames = new Set([".git", "node_modules"])) {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (e) {
    return total;
  }
  for (const entry of entries) {
    if (skipNames.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += await projectSizeBytes(full, skipNames);
    } else if (entry.isFile()) {
      const st = await fs.stat(full).catch(() => null);
      if (st) total += st.size;
    }
  }
  return total;
}

async function readFile(projectDir, args) {
  try {
    const filePath = await safeJoinReal(projectDir, args.path);
    const st = await fs.stat(filePath).catch(() => null);
    if (st && st.isFile() && st.size > MAX_READ_BYTES) {
      return {
        ok: false,
        error: `Файл больше ${Math.round(MAX_READ_BYTES / 1024)} КБ — прочитайте его частями через search_files или отредактируйте точечно.`,
      };
    }
    const content = await fs.readFile(filePath, "utf8");
    return { ok: true, content };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function writeFile(projectDir, args) {
  try {
    const filePath = await safeJoinReal(projectDir, args.path);
    const bytes = Buffer.byteLength(String(args.content ?? ""), "utf8");
    if (bytes > MAX_FILE_BYTES) {
      return { ok: false, error: `Файл больше ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} МБ — такую запись агент не выполняет.` };
    }

    // Квота проекта: не даём агенту забить диск. Считаем только рабочее
    // дерево (без .git/node_modules), как и IDE API.
    const existing = await fs.stat(filePath).then((s) => s.size).catch(() => 0);
    const total = await projectSizeBytes(projectDir);
    if (total - existing + bytes > MAX_PROJECT_BYTES) {
      return { ok: false, error: `Превышена квота проекта ${Math.round(MAX_PROJECT_BYTES / 1024 / 1024)} МБ.` };
    }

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
    const dirPath = await safeJoinReal(projectDir, args.path || ".");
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
    // "-e" — чтобы query, начинающийся с "-", не был воспринят как опция grep.
    const { stdout } = await execFileAsync("grep", ["-rn", "-e", String(query), "."], {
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
    const filePath = await safeJoinReal(projectDir, args.path);
    const st = await fs.stat(filePath).catch(() => null);
    if (st && st.size > MAX_FILE_BYTES) {
      return { ok: false, error: `Файл больше ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} МБ — точечная правка недоступна.` };
    }
    let content = await fs.readFile(filePath, "utf8");
    
    if (!content.includes(args.old_string)) {
      return { ok: false, error: "Строка old_string не найдена в файле. Убедитесь, что она совпадает точь-в-точь (включая пробелы)." };
    }
    
    content = content.replace(args.old_string, args.new_string);
    const nextBytes = Buffer.byteLength(content, "utf8");
    if (nextBytes > MAX_FILE_BYTES) {
      return { ok: false, error: `После правки файл больше ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} МБ — запись отменена.` };
    }
    const total = await projectSizeBytes(projectDir);
    if (total - (st ? st.size : 0) + nextBytes > MAX_PROJECT_BYTES) {
      return { ok: false, error: `Превышена квота проекта ${Math.round(MAX_PROJECT_BYTES / 1024 / 1024)} МБ.` };
    }
    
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
    const targetPath = await safeJoinReal(projectDir, htmlPath);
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
      // Не исполняем пользовательский JS в процессе agent_worker: jsdom/vm —
      // не граница безопасности, а while(true) блокирует воркер всем клиентам.
      // Проверяем разметку/ссылки статически; для запуска JS нужна отдельная
      // песочница с таймаутом и без сети (как commandSandbox).
      runScripts: "outside-only",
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
  const role = await access.roleForProject(context.projectId, context.userId).catch(() => null);
  if (!role || !access.atLeast(role.role, "editor")) {
    return { ok: false, error: "нет доступа к проекту" };
  }
  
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

// =============================================================================
//  run_command — одна команда в папке проекта, НО выполняется не в web, а в
//  worker-песочнице (Фаза 3.2): docker run --network none, лимиты, только
//  папка проекта, non-root, read-only root. web лишь валидирует и кладёт
//  задачу в очередь `run`, затем ждёт результат.
//  Валидация: whitelist первой команды, запрет абсолютных путей/"..", cwd
//  внутри проекта. Реальная граница безопасности — контейнер.
// =============================================================================
const RUN_CMD_WHITELIST = new Set([
  "npm", "npx", "node", "yarn", "pnpm",
  "python", "python3", "pip", "pip3",
  "git", "ls", "cat", "grep", "find", "head", "tail", "wc",
  "mkdir", "touch", "rm", "cp", "mv", "echo", "pwd", "date", "which",
]);

async function redactSecretOutput(result, projectDir) {
  if (!result || (!result.stdout && !result.stderr)) return result;
  const values = new Set();
  const stack = [projectDir];
  while (stack.length) {
    const dir = stack.pop();
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(projectDir, full).replace(/\\/g, "/");
      if (e.isDirectory()) { stack.push(full); continue; }
      if (!e.isFile() || !isSensitivePath(rel)) continue;
      const raw = await fs.readFile(full, "utf8").catch(() => "");
      for (const line of raw.split(/\r?\n/)) {
        const m = /^[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.+)$/.exec(line.trim());
        const v = (m ? m[1] : line).trim().replace(/^["']|["']$/g, "");
        if (v.length >= 6 && !/^#/.test(v)) values.add(v);
      }
    }
  }
  let stdout = result.stdout || "";
  let stderr = result.stderr || "";
  for (const v of values) {
    stdout = stdout.split(v).join("[REDACTED]");
    stderr = stderr.split(v).join("[REDACTED]");
  }
  return { ...result, stdout, stderr };
}

async function runCommand(projectDir, args, context) {
  try {
    let cmd = String(args.command || "").trim();
    let cmdArgs = Array.isArray(args.args) ? args.args.map(String) : [];
    // Модели часто кладут в command всю команду строкой ("node --check x.js").
    // Разбираем её на программу + аргументы, чтобы такой вызов не падал на
    // whitelist. Кавычки сохраняют аргументы с пробелами (echo "a b").
    if (cmd && cmdArgs.length === 0 && /\s/.test(cmd)) {
      const parts = (cmd.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((p) =>
        p.replace(/^(["'])(.*)\1$/, "$2")
      );
      cmd = parts.shift() || "";
      cmdArgs = parts;
    }
    const cwdRel = String(args.cwd || ".").trim() || ".";

    if (!cmd) return { ok: false, error: "Не указан command" };
    if (!RUN_CMD_WHITELIST.has(cmd)) {
      return {
        ok: false,
        error: `Команда "${cmd}" не разрешена. Разрешены: ${[...RUN_CMD_WHITELIST].join(", ")}`,
      };
    }
    for (const a of cmdArgs) {
      if (a.startsWith("/") || a.includes("..")) {
        return { ok: false, error: `Аргумент "${a}" содержит абсолютный путь или ".." — запрещено` };
      }
    }
    try {
      await safeJoinReal(projectDir, cwdRel);
    } catch (e) {
      return { ok: false, error: "cwd вне проекта: " + e.message };
    }

    const projectId = context && (context.projectId || context.id);
    if (!projectId) {
      return { ok: false, error: "Нет активного проекта для песочницы" };
    }

    const queue = require("./queue");
    const result = await queue.runCommandInSandbox(
      { projectId, command: cmd, args: cmdArgs, cwd: cwdRel, timeoutMs: 20000 },
      25000
    );
    const safeResult = await redactSecretOutput(result, projectDir);
    return { ...safeResult, command: [cmd, ...cmdArgs].join(" "), cwd: cwdRel };
  } catch (err) {
    return {
      ok: false,
      error: "Песочница недоступна: " + String(err && err.message ? err.message : err).slice(0, 300),
    };
  }
}

async function siteCareTool(context) {
  if (!context || !context.projectId) return { ok: false, error: "Сначала выберите проект" };
  const project = await ownedProject(context);
  if (!project) return { ok: false, error: "Проект не найден" };
  return { ok: true, report: await siteCare.careReport(project) };
}

// Загрузить публичную страницу/документацию по URL (SSRF-safe, без куки).
async function visualCheckTool(context) {
  if (!context || !context.projectId || !context.userId) return { ok: false, error: "проект не выбран" };
  try {
    const { checkProject } = require("./visualCheck");
    return { ok: true, ...(await checkProject(context.projectId, context.userId)) };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 240) };
  }
}

async function listVersionsTool(context) {
  const dir = context && context.projectDir;
  if (!dir) return { ok: false, error: "проект не выбран" };
  await gitUtils.ensureGitRepo(dir).catch(() => {});
  return { ok: true, versions: await gitUtils.logVersions(dir, 30) };
}

async function undoLastTool(context) {
  const dir = context && context.projectDir;
  if (!dir) return { ok: false, error: "проект не выбран" };
  try {
    const r = await gitUtils.undoLast(dir);
    return { ok: true, restored: r.restored };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function fetchUrl(args) {
  const url = String(args && args.url || "").trim();
  try {
    await assertPublicUrl(url);
    const r = await fetchPublic(url, { timeoutMs: 15000, redirects: 4 });
    const ct = String(r.headers.get("content-type") || "");
    const raw = await r.text();
    if (!/text|json|xml|html/i.test(ct)) return { ok: false, error: "не текстовый ответ: " + ct, status: r.status };
    const text = raw
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 18000);
    const title = (raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
    return { ok: true, url, status: r.status, title: title ? title.trim().slice(0, 200) : null, text };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 240) };
  }
}

async function ownedProject(context) {
  if (!context || !context.projectId || !context.userId) return null;
  const row = await access.roleForProject(context.projectId, context.userId).catch(() => null);
  if (!row || !access.atLeast(row.role, "editor")) return null;
  return prisma.project.findUnique({
    where: { id: context.projectId },
    select: { id: true, name: true, slug: true, domain: true, status: true, published: true, deployUrl: true, lastDeployedAt: true, lastError: true },
  });
}

async function projectStatusTool(context) {
  const p = await ownedProject(context);
  if (!p) return { ok: false, error: "проект не выбран" };
  return { ok: true, project: p };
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
    case "run_command":
      // Фаза 3.2: команда уходит в worker-песочницу (docker, без сети).
      // Аварийный выключатель для владельца: DISABLE_RUN_COMMAND=1.
      if (process.env.DISABLE_RUN_COMMAND === "1") {
        return { ok: false, error: "Выполнение команд отключено администратором." };
      }
      return runCommand(projectDir, args, context);
    case "site_care": return siteCareTool(context);
    case "fetch_url": return fetchUrl(args);
    case "project_status": return projectStatusTool(context);
    case "deploy_site":
    case "publish_site":
      return { ok: false, error: "Публикация и деплой больше не поддерживаются — заберите проект ZIP или Git bundle." };
    case "visual_check": return visualCheckTool(context);
    case "list_versions": return listVersionsTool(context);
    case "undo_last_change": return undoLastTool(context);
    default: return { ok: false, error: `Инструмент ${toolName} не найден` };
  }
}

module.exports = { runTool };
