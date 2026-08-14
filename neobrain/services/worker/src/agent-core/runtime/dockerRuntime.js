// =============================================================================
//  DockerRuntime — ИЗОЛИРОВАННЫЙ воркспейс для ПРОДА (паттерн OpenHands).
//  Поднимает эфемерный контейнер из образа sandbox-runtime и общается с его
//  Action Execution Server по HTTP (POST /execute_action).
//
//  Изоляция: без сети (--network none), non-root, лимиты CPU/RAM/PIDs, tmpfs,
//  drop caps, авто-удаление. Ключи API в контейнер НЕ передаются.
//
//  Требует доступ к docker на хосте. На VM без Docker используйте LocalRuntime.
// =============================================================================
const { spawn } = require("child_process");
const path = require("path");
const os = require("os");

const IMAGE = process.env.SANDBOX_IMAGE || "neobrain-sandbox-runtime:latest";
const BUILDS_DIR = process.env.BUILDS_DIR || path.join(os.homedir(), ".neobrain", "builds");

function sh(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args);
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(err || `${cmd} exit ${code}`))));
  });
}

class DockerRuntime {
  constructor(generationId) {
    this.id = generationId;
    this.host = path.join(BUILDS_DIR, generationId, "workspace");
    this.name = `nb-sbx-${generationId}`;
    this.port = null;
  }

  async init() {
    await sh("mkdir", ["-p", this.host]);
    // Запуск изолированного контейнера. Порт превью пробрасываем на localhost.
    await sh("docker", [
      "run", "-d", "--rm", "--name", this.name,
      "--network", "none",            // нет интернета
      "--cpus", "1", "--memory", "512m", "--pids-limit", "256",
      "--read-only", "--tmpfs", "/tmp",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      "-v", `${this.host}:/workspace`,
      "-p", "127.0.0.1:0:8099",       // случайный локальный порт → 8099 в контейнере
      IMAGE,
    ]);
    // Узнаём проброшенный порт.
    const portLine = await sh("docker", ["port", this.name, "8099/tcp"]);
    this.port = portLine.split(":").pop().trim();
    this.base = `http://127.0.0.1:${this.port}`;
    // Ждём готовности Action Execution Server.
    for (let i = 0; i < 30; i++) {
      try { const r = await fetch(`${this.base}/health`); if (r.ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 300));
    }
    return this;
  }

  async _action(action) {
    const r = await fetch(`${this.base}/execute_action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
    });
    return r.json();
  }

  async writeFiles(files) {
    for (const f of files) await this._action({ type: "fs.write", path: f.path, content: f.content });
    return { written: files.map((f) => f.path) };
  }
  readFile(rel) { return this._action({ type: "fs.read", path: rel }).then((o) => o.content); }
  listFiles() { return this._action({ type: "fs.list" }).then((o) => o.files); }
  verify(entry = "index.html") { return this._action({ type: "verify.headless", entry }); }
  previewDir() { return this.host; }

  async dispose() {
    try { await sh("docker", ["rm", "-f", this.name]); } catch {}
  }
}

module.exports = { DockerRuntime };
