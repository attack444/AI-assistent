// =============================================================================
//  Git-утилиты для проектов (Version Control / Rollback).
//  Позволяют агенту делать коммиты и откатывать изменения.
// =============================================================================
const { execFile } = require("child_process");
const util = require("util");
const fs = require("fs/promises");
const path = require("path");
const execFileAsync = util.promisify(execFile);

async function runGit(dir, args) {
  const { stdout, stderr } = await execFileAsync("git", args, { cwd: dir });
  return stdout || stderr;
}

async function ensureGitRepo(dir) {
  try {
    await fs.access(path.join(dir, ".git"));
    return { ok: true, message: "Git repo already exists" };
  } catch {
    // Инициализируем
    await runGit(dir, ["init"]);
    await runGit(dir, ["config", "user.email", "agent@neobrain.site"]);
    await runGit(dir, ["config", "user.name", "NeoBrain Agent"]);

    // Создаём .gitignore
    const gitignorePath = path.join(dir, ".gitignore");
    let gitignore = "node_modules/\n.git/\n*.log\n.DS_Store\n";
    await fs.writeFile(gitignorePath, gitignore, "utf8");

    await runGit(dir, ["add", ".gitignore"]);
    await runGit(dir, ["add", "."]);
    await runGit(dir, ["commit", "-m", "Initial commit"]);
    return { ok: true, message: "Git repo initialized" };
  }
}

async function commitChanges(dir, message) {
  try {
    // Проверяем, есть ли что коммитить
    const status = await runGit(dir, ["status", "--porcelain"]);
    if (!status.trim()) return { ok: true, message: "No changes to commit" };

    await runGit(dir, ["add", "."]);
    await runGit(dir, ["commit", "-m", message]);
    return { ok: true, message: "Committed: " + message };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function rollback(dir, steps = 1) {
  try {
    await runGit(dir, ["reset", "--hard", `HEAD~${steps}`]);
    return { ok: true, message: `Rolled back ${steps} commit(s)` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function logVersions(dir, limit = 20) {
  try {
    const out = await runGit(dir, ["log", "--pretty=format:%H%x1f%s%x1f%ci", "-n", String(Math.min(Math.max(Number(limit) || 20, 1), 50))]);
    return out.trim().split("\n").filter(Boolean).map((line) => {
      const [hash, subject, date] = line.split("\x1f");
      return { hash, subject, date };
    });
  } catch (e) {
    return [];
  }
}

async function resetTo(dir, hash) {
  if (!/^[0-9a-f]{7,40}$/i.test(String(hash || ""))) throw new Error("некорректный хеш версии");
  await runGit(dir, ["reset", "--hard", hash]);
  return { ok: true, hash };
}

async function undoLast(dir) {
  const log = await logVersions(dir, 2);
  if (log.length < 2) throw new Error("нет предыдущей версии");
  await runGit(dir, ["reset", "--hard", "HEAD~1"]);
  return { ok: true, restored: log[1].hash };
}

module.exports = { ensureGitRepo, commitChanges, rollback, logVersions, resetTo, undoLast };
