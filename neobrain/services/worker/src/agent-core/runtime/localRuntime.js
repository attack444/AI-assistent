// =============================================================================
//  LocalRuntime — воркспейс на ХОСТЕ (для разработки/тестов).
//  Тот же контракт, что у DockerRuntime (паттерн OpenHands: swap the workspace).
//  ВАЖНО: изоляции здесь нет — в проде используем DockerRuntime.
//
//  Контракт runtime:
//    writeFiles([{path,content}])  — записать файлы в воркспейс
//    readFile(path) / listFiles()
//    verify(entry)                 — запустить проверку (headless-рендер)
//    previewDir()                  — папка со статикой для превью
//    dispose()                     — очистка
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const os = require("os");
const { verifyHeadless } = require("../verify");

const BUILDS_DIR = process.env.BUILDS_DIR || path.join(os.homedir(), ".neobrain", "builds");

class LocalRuntime {
  constructor(generationId) {
    this.id = generationId;
    this.root = path.join(BUILDS_DIR, generationId);
    this.ws = path.join(this.root, "workspace");
  }

  async init() {
    await fs.mkdir(this.ws, { recursive: true });
    return this;
  }

  // Защита от выхода за пределы воркспейса (path traversal).
  _safe(rel) {
    const p = path.resolve(this.ws, rel);
    if (!p.startsWith(this.ws + path.sep) && p !== this.ws) {
      throw new Error(`Небезопасный путь: ${rel}`);
    }
    return p;
  }

  async writeFiles(files) {
    for (const f of files) {
      const p = this._safe(f.path);
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, f.content ?? "", "utf8");
    }
    return { written: files.map((f) => f.path) };
  }

  async readFile(rel) {
    return fs.readFile(this._safe(rel), "utf8");
  }

  async listFiles() {
    const out = [];
    const walk = async (dir, base = "") => {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const rel = path.join(base, e.name);
        if (e.isDirectory()) await walk(path.join(dir, e.name), rel);
        else {
          const st = await fs.stat(path.join(dir, e.name));
          out.push({ path: rel, bytes: st.size });
        }
      }
    };
    await walk(this.ws);
    return out;
  }

  // Самопроверка: рендерим index.html в headless-браузере, ловим ошибки консоли.
  async verify(entry = "index.html") {
    const file = this._safe(entry);
    try {
      await fs.access(file);
    } catch {
      return { ok: false, consoleErrors: [`нет файла ${entry}`], screenshot: null };
    }
    return verifyHeadless(file, this.root);
  }

  previewDir() {
    return this.ws;
  }

  async dispose() {
    // Локально не удаляем — превью нужно смотреть. Docker-рантайм удаляет контейнер.
  }
}

module.exports = { LocalRuntime, BUILDS_DIR };
