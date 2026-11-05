// =============================================================================
//  ПЕСОЧНИЦА КОМАНД (Фаза 3.1/3.2 плана AI IDE).
//
//  Живёт в worker: у web-контейнера нет /var/run/docker.sock, поэтому
//  run_command больше не делает spawn в процессе web (это был RCE с доступом
//  к чужим проектам). Каждая команда — одноразовый Docker-контейнер:
//    * --network none        — никакой сети/SSRF/эксфильтрации;
//    * только папка проекта  — /work, без остальных проектов и /app;
//    * --read-only + tmpfs   — корень ФС только для чтения, /tmp в памяти;
//    * --user 1000:1000      — не root;
//    * --cap-drop ALL, no-new-privileges;
//    * лимиты RAM/CPU/PID и жёсткий таймаут;
//    * окружение без секретов (только HOME/PATH).
//
//  Образы: node:22-alpine (node/npm/утилиты), python:3-alpine (python/pip),
//  deploy-neobrain-worker:latest (git — в node-образе его нет).
// =============================================================================
const { execFile } = require("child_process");
const fs = require("fs/promises");
const path = require("path");

const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";
const SITES_HOST_DIR = process.env.DEPLOY_SITES_HOST_DIR || SITES_ROOT;
const NODE_IMAGE = process.env.SANDBOX_NODE_IMAGE || "node:22-alpine";
const PYTHON_IMAGE = process.env.SANDBOX_PYTHON_IMAGE || "python:3-alpine";
const GIT_IMAGE = process.env.SANDBOX_GIT_IMAGE || "deploy-neobrain-worker:latest";

const SAFE_PROJECT_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_OUTPUT = 10_000;
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_TIMEOUT_MS = 25_000;

// Секреты проекта не должны быть доступны даже через shell в песочнице.
// Монтируем /dev/null поверх каждого такого файла: путь остаётся, чтение пустое.
const SECRET_PATH = /(^|[\\/])(\.env($|\.)|\.npmrc|\.git-credentials|id_(rsa|ed25519|ecdsa)|secrets?($|\.)|[^\\/]+\.(pem|key|p12|pfx))$/i;

async function collectSecretMounts(projectDir) {
  const mounts = [];
  const walk = async (dir, relBase) => {
    if (mounts.length >= 300) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const rel = relBase ? `${relBase}/${e.name}` : e.name;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full, rel);
      } else if (e.isFile() && SECRET_PATH.test(rel)) {
        mounts.push(rel);
      }
    }
  };
  await walk(projectDir, "");
  return mounts;
}

// Тот же whitelist, что и в web (defense in depth — worker не доверяет payload).
const ALLOWED_COMMANDS = new Set([
  "npm", "npx", "node", "yarn", "pnpm",
  "python", "python3", "pip", "pip3",
  "git", "ls", "cat", "grep", "find", "head", "tail", "wc",
  "mkdir", "touch", "rm", "cp", "mv", "echo", "pwd", "date", "which",
]);

function imageForCommand(command) {
  if (command === "git") return { image: GIT_IMAGE, entry: "git" };
  if (/^python3?$/.test(command)) {
    return { image: PYTHON_IMAGE, entry: command === "python" ? "python3" : command };
  }
  if (/^pip3?$/.test(command)) {
    return { image: PYTHON_IMAGE, entry: command === "pip" ? "pip3" : command };
  }
  return { image: NODE_IMAGE, entry: command };
}

function validateJobData(data) {
  const src = data && typeof data === "object" ? data : {};
  const projectId = String(src.projectId || "");
  if (!SAFE_PROJECT_ID.test(projectId)) {
    throw new Error("недопустимый projectId");
  }
  const command = String(src.command || "").trim();
  if (!ALLOWED_COMMANDS.has(command)) {
    throw new Error(`команда "${command}" не разрешена в песочнице`);
  }
  const args = Array.isArray(src.args) ? src.args.map((a) => String(a)) : [];
  for (const a of args) {
    // Как и раньше: без абсолютных путей и выхода из проекта. В песочнице это
    // не критично, но лишний слой защиты не мешает.
    if (a.startsWith("/") || a.includes("..")) {
      throw new Error(`аргумент "${a}" содержит абсолютный путь или ".."`);
    }
  }
  const cwd = String(src.cwd || ".").trim() || ".";
  if (cwd.startsWith("/") || cwd.split(/[\\/]/).includes("..")) {
    throw new Error("cwd вне проекта");
  }
  const timeoutMs = Math.min(
    Math.max(Number(src.timeoutMs) || DEFAULT_TIMEOUT_MS, 1000),
    MAX_TIMEOUT_MS
  );
  return { projectId, command, args, cwd, timeoutMs };
}

function sh(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15_000, maxBuffer: 2 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

function truncate(s) {
  const str = String(s || "");
  return str.length > MAX_OUTPUT ? str.slice(0, MAX_OUTPUT) + "\n…(вывод обрезан)" : str;
}

async function runCommandInSandbox(rawData) {
  const { projectId, command, args, cwd, timeoutMs } = validateJobData(rawData);

  const projectDir = path.join(SITES_ROOT, projectId);
  const hostProjectDir = path.join(SITES_HOST_DIR, projectId);
  try {
    // Проверяем путь ВНУТРИ контейнера worker (/data/sites), а не хостовый:
    // хостовый /opt/neobrain/deployed-sites нужен только Docker-демону для -v.
    await fs.access(projectDir);
  } catch {
    return { ok: false, error: "каталог проекта не найден", exitCode: null };
  }

  const { image, entry } = imageForCommand(command);
  const name = `nb-run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const workdir = cwd === "." ? "/work" : `/work/${cwd.replace(/^\.?\//, "")}`;
  const secretMounts = await collectSecretMounts(projectDir);

  const dockerArgs = [
    // -d, а НЕ foreground: при таймауте нужно уметь прибить контейнер.
    // В foreground docker CLI, привязанный к бесконечной команде, не всегда
    // завершается по SIGTERM — задача висела до таймаута очереди (проверено
    // живой приёмкой). Здесь контейнер отдельно, wait с таймаутом, rm -f.
    "run", "-d", "--name", name,
    "--network", "none",
    "--memory", "512m",
    "--cpus", "0.5",
    "--pids-limit", "128",
    "--read-only",
    "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m,mode=1777",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--user", "1000:1000",
    "-e", "HOME=/tmp",
    "-e", "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    "-v", `${hostProjectDir}:/work`,
    ...secretMounts.flatMap((rel) => ["-v", `/dev/null:/work/${rel}:ro`]),
    "-w", workdir,
    "--entrypoint", entry,
    image,
    ...args,
  ];

  const started = Date.now();
  const start = await sh("docker", dockerArgs, { timeout: 15_000 });
  if (start.err || !start.stdout.trim()) {
    await sh("docker", ["rm", "-f", name], { timeout: 5000 });
    return {
      ok: false,
      error: "Не удалось запустить контейнер песочницы: " +
        String((start.err && start.err.message) || start.stderr || "docker run").slice(0, 300),
      exitCode: null,
      stdout: truncate(start.stdout),
      stderr: truncate(start.stderr),
      durationMs: Date.now() - started,
    };
  }

  // Ждём завершения контейнера, но не дольше таймаута команды.
  const wait = await sh("docker", ["wait", name], { timeout: timeoutMs + 1000 });
  const timedOut =
    !!wait.err && (wait.err.killed || /ETIMEDOUT|timed out/i.test(String(wait.err.message)));

  // Логи читаем ДО удаления контейнера; --rm не используем.
  const logs = await sh("docker", ["logs", name], { timeout: 5000 });
  await sh("docker", ["rm", "-f", name], { timeout: 5000 });
  const durationMs = Date.now() - started;
  const stdout = truncate(logs.stdout);
  const stderr = truncate(logs.stderr);

  if (timedOut) {
    return {
      ok: false,
      error: `Команда прервана по таймауту (${Math.round(timeoutMs / 1000)} с)`,
      timedOut: true,
      exitCode: null,
      stdout,
      stderr,
      durationMs,
    };
  }

  if (wait.err && (wait.err.code === "ENOENT" || /Cannot connect to the Docker daemon/i.test(wait.stderr))) {
    return {
      ok: false,
      error: "Песочница недоступна: Docker не отвечает",
      exitCode: null,
      stdout,
      stderr,
      durationMs,
    };
  }

  const exitCode = wait.err
    ? (typeof wait.err.code === "number" ? wait.err.code : 1)
    : (Number.parseInt(String(wait.stdout).trim(), 10) || 0);
  if (exitCode === 0) {
    return { ok: true, exitCode: 0, stdout, stderr, durationMs };
  }
  return {
    ok: false,
    error: `Команда завершилась с кодом ${exitCode}`,
    exitCode,
    stdout,
    stderr,
    durationMs,
  };
}

module.exports = {
  runCommandInSandbox,
  imageForCommand,
  validateJobData,
  ALLOWED_COMMANDS,
};
