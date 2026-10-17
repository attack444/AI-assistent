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

module.exports = { ensureGitRepo, commitChanges, rollback };
