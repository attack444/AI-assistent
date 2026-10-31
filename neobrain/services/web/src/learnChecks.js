// Авто-проверки заданий NeoBrain Learn (порт логики project/learn_checks.py).
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Запуск ученического Python в песочнице.
// Приоритет — Docker: --network none, лимиты, чужой пользователь. Но web-сервис
// в проде запускается БЕЗ /var/run/docker.sock (docker-операции делегируются
// worker'у, см. projectController), поэтому при недоступном Docker честно
// откатываемся на локальный python3 с пустым окружением и ulimit — иначе все
// проверки python_stdout падали с «Python не запустился на сервере».
let dockerAvailable = null;
function hasDocker() {
  if (dockerAvailable !== null) return dockerAvailable;
  // Явное отключение Docker-пути (LEARN_CHECK_DOCKER=0) нужно тестам и CI:
  // на GitHub-раннере docker есть, но запуск python-контейнера там не
  // гарантирован, из-за чего тест python_stdout падал и блокировал деплой.
  if (process.env.LEARN_CHECK_DOCKER === "0") {
    dockerAvailable = false;
    return dockerAvailable;
  }
  try {
    if (!fs.existsSync("/var/run/docker.sock")) {
      dockerAvailable = false;
      return dockerAvailable;
    }
  } catch {
    dockerAvailable = false;
    return dockerAvailable;
  }
  const probe = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: 2000 });
  dockerAvailable = !probe.error && probe.status === 0;
  return dockerAvailable;
}

// Docker-вариант. ВАЖНО: нельзя запускать `docker run -i` через spawnSync:
// при таймауте Node убивает только CLI, а контейнер продолжает жить и держит
// унаследованный stdin/stdout-пайп — spawnSync ждёт EOF и зависает навсегда
// (проверка с `while True` вешала HTTP-запрос). Поэтому код кладём в
// одноразовый каталог, контейнер стартуем detached, ждём `docker wait`
// с таймаутом и в любом случае убираем контейнер.
function runPythonInDocker(code) {
  const name = "nb-learn-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-learn-"));
  try {
    fs.writeFileSync(path.join(dir, "main.py"), code);
    // /work монтируется read-only; каталог должен быть читаем для nobody.
    fs.chmodSync(dir, 0o755);
    fs.chmodSync(path.join(dir, "main.py"), 0o644);
    const start = spawnSync("docker", [
      "run", "-d", "--name", name,
      "--network", "none",
      "--memory", "128m",
      "--cpus", "0.5",
      "--pids-limit", "16",
      "--user", "nobody",
      "-v", dir + ":/work:ro",
      "-w", "/work",
      "python:3-alpine",
      "python3", "-I", "-S", "main.py",
    ], { encoding: "utf8", timeout: 5000, maxBuffer: 64 * 1024 });
    if (start.error || start.status !== 0) {
      const err = start.error || new Error((start.stderr || "docker run failed").trim().slice(0, 200));
      return { error: err, status: null, stdout: "", stderr: start.stderr || "" };
    }

    const wait = spawnSync("docker", ["wait", name], { encoding: "utf8", timeout: 6000, maxBuffer: 64 * 1024 });
    const timedOut = !!(wait.error && (wait.error.code === "ETIMEDOUT" || wait.error.errno === "ETIMEDOUT"));
    if (timedOut) {
      const err = new Error("ETIMEDOUT");
      err.code = "ETIMEDOUT";
      return { error: err, status: null, stdout: "", stderr: "" };
    }
    if (wait.error || wait.status !== 0) {
      return { error: wait.error || new Error("docker wait failed"), status: null, stdout: "", stderr: "" };
    }

    const logs = spawnSync("docker", ["logs", name], { encoding: "utf8", timeout: 3000, maxBuffer: 64 * 1024 });
    const exitCode = Number.parseInt(String(wait.stdout || "").trim(), 10);
    return {
      error: null,
      status: Number.isFinite(exitCode) ? exitCode : 1,
      stdout: logs.stdout || "",
      stderr: logs.stderr || "",
    };
  } finally {
    spawnSync("docker", ["rm", "-f", name], { timeout: 5000, stdio: "ignore" });
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* временный каталог уберёт ОС */
    }
  }
}

// Локальный fallback: пустое окружение (секреты процесса не видны), лимиты
// CPU/памяти/файлов/процессов через ulimit, жёсткий таймаут. Сеть здесь не
// отрезать (unshare в Docker с дефолтным seccomp недоступен), поэтому
// основной путь — Docker.
function runPythonLocal(code) {
  const limits = "ulimit -t 5 -v 262144 -f 1024 -u 16 -c 0";
  return spawnSync("sh", ["-c", limits + "; exec python3 -I -S -"], {
    input: code,
    env: { PATH: "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8" },
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 64 * 1024,
  });
}

function runPythonSandboxed(code) {
  return hasDocker() ? runPythonInDocker(code) : runPythonLocal(code);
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

// Код Python может исполняться удалённо (worker + docker --network none),
// если вызывающий передал pythonRunner. Если воркер недоступен/упал —
// откатываемся на локальный запуск, чтобы урок не сломался.
async function runPythonFor(code, opts) {
  if (opts && typeof opts.pythonRunner === "function") {
    try {
      const remote = await opts.pythonRunner(code);
      if (remote && typeof remote === "object") return remote;
    } catch (e) {
      /* fallback ниже */
    }
  }
  return runPythonSandboxed(code);
}

async function checkOne(check, files, opts = {}) {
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
    let run;
    try {
      run = await runPythonFor(code, opts);
    } catch (e) {
      return { ok: false, message: hint || `Python не запустился на сервере: ${e.message}` };
    }
    if (run.error) {
      const timedOut = run.error.code === "ETIMEDOUT" || run.error.errno === "ETIMEDOUT";
      return {
        ok: false,
        message: hint || (timedOut ? "Программа работала дольше 5 секунд — есть бесконечный цикл?" : "Python не запустился на сервере"),
      };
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
  }

  return { ok: false, message: `Неизвестный тип проверки: ${ctype}` };
}

async function runChecks(checks, filesInput, opts = {}) {
  const files = normalizeFiles(filesInput);
  const results = [];
  let passed = true;
  for (let i = 0; i < (checks || []).length; i++) {
    const check = checks[i];
    if (!check || typeof check !== "object") continue;
    const { ok, message } = await checkOne(check, files, opts);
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
