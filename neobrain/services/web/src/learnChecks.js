// Авто-проверки заданий NeoBrain Learn (порт логики project/learn_checks.py).
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Есть ли возможность отрезать сеть через user+network namespace (недоступно
// в Docker с дефолтным seccomp — тогда работаем без него).
let unshareAvailable = null;
function sandboxPrefix() {
  if (unshareAvailable === null) {
    const probe = spawnSync("unshare", ["-rn", "true"], { timeout: 2000 });
    unshareAvailable = !probe.error && probe.status === 0;
  }
  return unshareAvailable ? "unshare -rn -- " : "";
}

// Запуск ученического Python в изолированном подпроцессе:
// пустое окружение (никаких секретов процесса), python -I -S, лимиты
// CPU/памяти/файлов/процессов через ulimit, без сети (если доступен unshare).
function runPythonSandboxed(scriptPath, cwd) {
  const limits = "ulimit -t 5 -v 262144 -f 1024 -u 16 -c 0";
  return spawnSync("sh", ["-c", `${limits}; exec ${sandboxPrefix()}python3 -I -S \"$0\"`, scriptPath], {
    cwd,
    env: { PATH: "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8" },
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 64 * 1024,
  });
}

function normalizeFiles(files) {
  const map = {};
  if (Array.isArray(files)) {
    for (const f of files) {
      if (!f || !f.path) continue;
      const p = String(f.path).trim().replace(/^\/+/, "");
      map[p] = String(f.content ?? "");
    }
  } else if (files && typeof files === "object") {
    for (const [p, c] of Object.entries(files)) {
      map[String(p).replace(/^\/+/, "")] = String(c ?? "");
    }
  }
  return map;
}

function checkOne(check, files) {
  const ctype = String(check.type || "").trim();
  const filePath = String(check.path || "").trim().replace(/^\/+/, "");
  const hint = check.hint || check.message || "";

  if (ctype === "file_exists") {
    const ok = filePath in files;
    return { ok, message: hint || (ok ? `Файл ${filePath} найден` : `Создай файл ${filePath}`) };
  }

  if (filePath && !(filePath in files)) {
    return { ok: false, message: hint || `Файл ${filePath} не найден` };
  }

  const content = files[filePath] || "";

  if (ctype === "file_contains") {
    const needle = String(check.value || "");
    if (!needle) return { ok: false, message: "Пустая проверка" };
    const ok = content.includes(needle);
    return {
      ok,
      message: hint || (ok ? `В ${filePath} есть нужный фрагмент` : `В ${filePath} добавь: ${needle}`),
    };
  }

  if (ctype === "file_matches") {
    const pattern = String(check.pattern || check.value || "");
    if (!pattern) return { ok: false, message: "Пустой шаблон" };
    try {
      const ok = new RegExp(pattern, "im").test(content);
      return {
        ok,
        message: hint || (ok ? `В ${filePath} код соответствует заданию` : `В ${filePath} не хватает нужного кода`),
      };
    } catch (e) {
      return { ok: false, message: `Ошибка шаблона: ${e.message}` };
    }
  }

  if (ctype === "file_not_contains") {
    const needle = String(check.value || "");
    const ok = !content.includes(needle);
    return { ok, message: hint || `В ${filePath} не должно быть «${needle}»` };
  }

  if (ctype === "python_stdout") {
    const codePath = String(check.path || "main.py").replace(/^\/+/, "");
    const code = files[codePath];
    if (!code) return { ok: false, message: hint || `Нужен файл ${codePath}` };
    if (code.length > 20000) return { ok: false, message: "Слишком длинная программа для проверки" };
    const expected = String(check.value || "").trim();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-learn-"));
    try {
      const scriptPath = path.join(tmpDir, codePath.includes("/") ? "main.py" : codePath);
      fs.writeFileSync(scriptPath, code, "utf8");
      const run = runPythonSandboxed(scriptPath, tmpDir);
      if (run.error) {
        const timedOut = run.error.code === "ETIMEDOUT" || run.error.errno === "ETIMEDOUT";
        return { ok: false, message: hint || (timedOut ? "Программа работала дольше 5 секунд — есть бесконечный цикл?" : "Python не запустился на сервере") };
      }
      const out = (run.stdout || "").trim();
      if (run.status !== 0) {
        return { ok: false, message: hint || `Ошибка: ${(run.stderr || "").slice(0, 200)}` };
      }
      const ok = out === expected || out.includes(expected);
      return {
        ok,
        message: hint || (ok ? "Вывод программы верный" : `Ожидался вывод «${expected}», получили «${out.slice(0, 80)}»`),
      };
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (_) {}
    }
  }

  return { ok: false, message: `Неизвестный тип проверки: ${ctype}` };
}

function runChecks(checks, filesInput) {
  const files = normalizeFiles(filesInput);
  const results = [];
  let passed = true;
  for (let i = 0; i < (checks || []).length; i++) {
    const check = checks[i];
    if (!check || typeof check !== "object") continue;
    const { ok, message } = checkOne(check, files);
    results.push({
      index: i,
      type: check.type,
      path: check.path,
      ok,
      message,
    });
    if (!ok) passed = false;
  }
  return { ok: true, passed, results, total: results.length };
}

module.exports = { runChecks, normalizeFiles };
