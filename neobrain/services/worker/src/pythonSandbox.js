// Песочница для проверок Python в NeoBrain Learn (живёт в worker).
// У web-контейнера нет /var/run/docker.sock, поэтому код ученика исполняется
// здесь: docker run с --network none, лимитами и пользователем nobody.
// Файл монтируется из bind-mount'а worker'а; в docker передаётся ПУТЬ ХОСТА.
const { execFile } = require("child_process");
const fs = require("fs/promises");
const path = require("path");

const SITES_ROOT = process.env.SITES_ROOT || "/data/sites";
const SITES_HOST_DIR = process.env.DEPLOY_SITES_HOST_DIR || SITES_ROOT;
const IMAGE = process.env.LEARN_PYTHON_IMAGE || "python:3-alpine";
const SANDBOX_SUBDIR = ".nb-sandbox";

function sh(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15000, maxBuffer: 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

// Возвращает { status, stdout, stderr, error } — тот же контракт, что у
// spawnSync в web-версии, чтобы learnChecks не пришлось ветвить логику.
async function runPythonInSandbox(code) {
  const id = Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  const name = "nb-learn-" + id;
  const dir = path.join(SITES_ROOT, SANDBOX_SUBDIR, id);
  const hostDir = path.join(SITES_HOST_DIR, SANDBOX_SUBDIR, id);

  await fs.mkdir(dir, { recursive: true, mode: 0o755 });
  await fs.writeFile(path.join(dir, "main.py"), code, { mode: 0o644 });
  // nobody должен прочитать файл
  await fs.chmod(dir, 0o755).catch(() => {});
  await fs.chmod(path.join(dir, "main.py"), 0o644).catch(() => {});

  try {
    const start = await sh(
      "docker",
      [
        "run", "-d", "--name", name,
        "--network", "none",
        "--memory", "128m",
        "--cpus", "0.5",
        "--pids-limit", "16",
        "--user", "nobody",
        "-v", hostDir + ":/work:ro",
        "-w", "/work",
        IMAGE,
        "python3", "-I", "-S", "main.py",
      ],
      { timeout: 15000 }
    );
    if (start.err || !start.stdout.trim()) {
      return {
        error: start.err || new Error("docker run failed"),
        status: null,
        stdout: "",
        stderr: start.stderr,
      };
    }

    const wait = await sh("docker", ["wait", name], { timeout: 6000 });
    if (wait.err) {
      const timedOut = wait.err.killed || /ETIMEDOUT|timed out/i.test(String(wait.err.message));
      const err = new Error(timedOut ? "ETIMEDOUT" : wait.err.message);
      if (timedOut) err.code = "ETIMEDOUT";
      return { error: err, status: null, stdout: "", stderr: "" };
    }

    const logs = await sh("docker", ["logs", name], { timeout: 5000 });
    const exitCode = Number.parseInt(wait.stdout.trim(), 10);
    return {
      error: null,
      status: Number.isFinite(exitCode) ? exitCode : 1,
      stdout: logs.stdout,
      stderr: logs.stderr,
    };
  } finally {
    await sh("docker", ["rm", "-f", name], { timeout: 5000 });
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { runPythonInSandbox };
