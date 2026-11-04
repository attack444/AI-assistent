// =============================================================================
//  Git-утилиты для проектов (Version Control / Rollback).
//  Позволяют агенту делать коммиты и откатывать изменения.
// =============================================================================
const { execFile, spawn } = require("child_process");
const util = require("util");
const fs = require("fs/promises");
const path = require("path");
const execFileAsync = util.promisify(execFile);

async function runGit(dir, args, opts = {}) {
  const { stdout, stderr } = await execFileAsync("git", args, { cwd: dir, ...opts });
  return stdout || stderr;
}

// Импорт публичного Git-репозитория в пустую папку проекта.
// URL проходит allowlist-валидацию в projectController; здесь — таймаут,
// запрет интерактивного ввода пароля и жёсткий лимит размера 50 МБ.
async function dirSizeBytes(dir) {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSizeBytes(full);
    else if (entry.isFile()) {
      try { total += (await fs.stat(full)).size; } catch { /* файл исчез */ }
    }
  }
  return total;
}

async function clonePublicRepo(repoUrl, dest, { timeoutMs = 60000, maxBytes = 50 * 1024 * 1024 } = {}) {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "echo",
  };
  return new Promise((resolve, reject) => {
    const child = spawn(
      "git",
      ["-c", "core.symlinks=false", "clone", "--depth", "1", "--single-branch", "--no-tags", repoUrl, dest],
      { env, detached: true, stdio: ["ignore", "pipe", "pipe"] }
    );
    let stderr = "";
    let timer = null;
    let sizeTimer = null;
    let finished = false;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (sizeTimer) clearInterval(sizeTimer);
      timer = null;
      sizeTimer = null;
    };
    const killTree = () => {
      try { process.kill(-child.pid, "SIGKILL"); } catch { /* not a group */ }
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
    };
    const fail = (message) => {
      if (finished) return;
      finished = true;
      cleanup();
      killTree();
      reject(new Error(message));
    };

    child.stderr.on("data", (chunk) => {
      if (stderr.length < 8000) stderr += chunk.toString();
    });
    child.on("error", (err) => fail("git clone: " + err.message));
    child.on("close", async (code) => {
      if (finished) return;
      let size = 0;
      try { size = await dirSizeBytes(dest); } catch { /* ignore */ }
      if (size > maxBytes) {
        return fail("превышен лимит размера репозитория 50 МБ");
      }
      if (code !== 0) {
        return fail("git clone завершился с ошибкой" + (stderr ? ": " + stderr.trim().slice(0, 400) : ""));
      }
      finished = true;
      cleanup();
      resolve({ ok: true, bytes: size });
    });

    timer = setTimeout(() => fail("git clone превысил таймаут 60 секунд"), timeoutMs);
    sizeTimer = setInterval(async () => {
      if (finished) return;
      const size = await dirSizeBytes(dest).catch(() => 0);
      if (size > maxBytes) fail("превышен лимит размера репозитория 50 МБ");
    }, 500);
  });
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

// =============================================================================
//  Фаза 2.2: diff последней задачи агента и отклонение (revert).
//
//  Задача агента = коммит "Agent: ...". Показываем diff от родителя к
//  рабочему дереву (включая незакоммиченные правки редактора). «Отклонить» =
//  git revert последнего Agent-коммита (история сохраняется, revert-коммит
//  создаётся), файлы возвращаются к состоянию до задачи.
// =============================================================================
const MAX_DIFF = 200_000;

function isValidSha(ref) {
  return /^[0-9a-f]{7,40}$/i.test(String(ref || ""));
}

async function headSha(dir) {
  try {
    return (await runGit(dir, ["rev-parse", "HEAD"])).trim();
  } catch {
    return null;
  }
}

async function resolveCommit(dir, ref) {
  if (!isValidSha(ref)) throw new Error("некорректный хеш версии");
  try {
    return (await runGit(dir, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
  } catch {
    throw new Error("версия не найдена");
  }
}

function parseDiffFiles(diff) {
  const files = [];
  const seen = new Set();
  for (const line of String(diff).split("\n")) {
    const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (!m) continue;
    const name = m[2];
    if (!seen.has(name)) {
      seen.add(name);
      files.push(name);
    }
  }
  return files;
}

// from — коммит; to не задан → diff коммита from к рабочему дереву.
async function diffFrom(dir, from, to = null) {
  const fromSha = await resolveCommit(dir, from);
  const toSha = to ? await resolveCommit(dir, to) : null;
  const args = ["diff", "--no-color", "--unified=3", fromSha];
  if (toSha) args.push(toSha);
  args.push("--");
  const { stdout } = await execFileAsync("git", args, {
    cwd: dir,
    maxBuffer: 4 * 1024 * 1024,
  });
  const raw = String(stdout || "");
  const truncated = raw.length > MAX_DIFF;
  const diff = truncated ? raw.slice(0, MAX_DIFF) + "\n…(diff обрезан)" : raw;
  return {
    from: fromSha,
    to: toSha || (await headSha(dir)),
    diff,
    files: parseDiffFiles(raw),
    truncated,
  };
}

// Последняя задача агента: HEAD = "Agent: ..."; иначе изменений нет.
async function lastAgentChange(dir) {
  const head = await headSha(dir);
  if (!head) return { from: null, to: null, subject: "", diff: "", files: [] };
  const subject = (await runGit(dir, ["log", "-1", "--pretty=%s"])).trim();
  if (!/^Agent:\s/.test(subject)) {
    return { from: null, to: head, subject, diff: "", files: [] };
  }
  let parent;
  try {
    parent = (await runGit(dir, ["rev-parse", "HEAD~1"])).trim();
  } catch {
    return { from: null, to: head, subject, diff: "", files: [] };
  }
  return { ...(await diffFrom(dir, parent)), subject };
}

// Отклонить последнюю задачу агента. Только Agent-коммит; revert, не reset.
async function revertLast(dir) {
  const head = await headSha(dir);
  if (!head) throw new Error("в проекте нет истории изменений");
  const subject = (await runGit(dir, ["log", "-1", "--pretty=%s"])).trim();
  if (!/^Agent:\s/.test(subject)) {
    throw new Error("последняя версия создана не агентом — отклонять нечего");
  }
  const count = Number.parseInt((await runGit(dir, ["rev-list", "--count", "HEAD"])).trim(), 10);
  if (!Number.isFinite(count) || count < 2) throw new Error("нет предыдущей версии");

  try {
    await runGit(dir, ["revert", "--no-edit", head]);
  } catch (e) {
    await runGit(dir, ["revert", "--abort"]).catch(() => {});
    const detail = String((e && (e.stderr || e.message)) || "").trim().slice(0, 300);
    throw new Error("Не удалось отклонить изменения: " + (detail || "конфликт правок"));
  }
  return { reverted: head, head: await headSha(dir), subject };
}

async function createBundle(dir, outPath) {
  await ensureGitRepo(dir);
  await runGit(dir, ["bundle", "create", outPath, "--all"]);
  return outPath;
}

module.exports = {
  ensureGitRepo,
  createBundle,
  commitChanges,
  rollback,
  logVersions,
  resetTo,
  undoLast,
  diffFrom,
  lastAgentChange,
  revertLast,
  headSha,
  resolveCommit,
  clonePublicRepo,
  MAX_DIFF,
};
