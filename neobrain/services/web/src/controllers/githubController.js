// =============================================================================
//  GitHub-контроллер (REST): статус подключения, OAuth/PAT, репозитории,
//  и главное — «запушить и развернуть»: файлы проекта (SITES_ROOT/<projectId>,
//  которые собрал чат) → GitHub → автодеплой на наш хостинг.
//
//  Все маршруты под requireAuth (кроме /callback — публичный OAuth-колбэк).
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const gh = require("../github");
const prisma = require("../db");
const { addJob } = require("../queue");
const config = require("../config");

// Достать сохранённый токен; если GitHub не подключён — 403 с подсказкой.
async function requireCred(req, res) {
  const cred = await gh.getToken(req.user.id);
  if (!cred) {
    res.status(403).json({
      error: "GitHub не подключён. Откройте панель GitHub в чате и подключите аккаунт или добавьте персональный токен.",
    });
    return null;
  }
  return cred;
}

// --- Статус подключения для текущего пользователя --------------------------
async function status(req, res) {
  const cred = await gh.getToken(req.user.id);
  res.json({
    configured: gh.oauthConfigured(),
    connected: Boolean(cred),
    login: cred ? cred.login : null,
    name: cred ? cred.name : null,
    avatar: cred ? cred.avatar : null,
  });
}

// --- Ссылка на OAuth-авторизацию GitHub ------------------------------------
async function authUrl(req, res) {
  if (!gh.oauthConfigured()) {
    return res.status(400).json({
      error: "OAuth GitHub не настроен на сервере. Подключите GitHub через персональный токен (POST /api/github/token).",
    });
  }
  res.json({ url: gh.authUrl(req.user.id) });
}

// --- OAuth-колбэк GitHub (публичный) ---------------------------------------
async function callback(req, res) {
  const { code, state, error } = req.query;
  if (error || !code || !state) return res.redirect("/neobrain/chat?github=error");
  const userId = await gh.consumeState(String(state));
  if (!userId) return res.redirect("/neobrain/chat?github=error");
  try {
    const token = await gh.exchangeCode(String(code));
    await gh.setToken(userId, token);
    res.redirect("/neobrain/chat?github=connected");
  } catch (e) {
    console.error("[github] callback:", e.message);
    res.redirect("/neobrain/chat?github=error");
  }
}

// --- Сохранить персональный токен (PAT) ------------------------------------
async function saveToken(req, res) {
  const { token } = req.body;
  if (!token || typeof token !== "string") {
    return res.status(400).json({ error: "Не передан токен GitHub." });
  }
  const t = token.trim();
  if (!/^(gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}$/.test(t)) {
    return res.status(400).json({
      error: "Похоже, это не токен GitHub. Нужен Personal Access Token: ghp_… / gho_… / github_pat_…",
    });
  }
  try {
    const info = await gh.setToken(req.user.id, t);
    res.json({ ok: true, ...info });
  } catch (e) {
    res.status(400).json({ error: `Не удалось проверить токен: ${e.message}` });
  }
}

// --- Отключить GitHub --------------------------------------------------------
async function disconnect(req, res) {
  await gh.clearToken(req.user.id);
  res.json({ ok: true });
}

// --- Список репозиториев ----------------------------------------------------
async function repos(req, res) {
  const cred = await requireCred(req, res);
  if (!cred) return;
  const list = await gh.listRepos(cred.token, { visibility: req.query.visibility || undefined });
  res.json({ repos: list });
}

// --- Ветки репозитория -------------------------------------------------------
async function branches(req, res) {
  const cred = await requireCred(req, res);
  if (!cred) return;
  const branchList = await gh.listBranches(cred.token, req.params.owner, req.params.repo);
  res.json({ branches: branchList });
}

// --- Создать новый репозиторий ----------------------------------------------
async function createRepo(req, res) {
  const cred = await requireCred(req, res);
  if (!cred) return;
  const { name, description, private: isPrivate } = req.body;
  if (!name || typeof name !== "string" || !/^[A-Za-z0-9._-]{1,100}$/.test(name)) {
    return res.status(400).json({ error: "Некорректное имя репозитория (A-Za-z0-9._-, до 100 символов)." });
  }
  const repo = await gh.createRepo(cred.token, {
    name,
    description: typeof description === "string" ? description : "",
    private: Boolean(isPrivate),
  });
  res.status(201).json({ repo });
}

// ---------------------------------------------------------------------------
//  Рекурсивный обход папки проекта (SITES_ROOT/<projectId>) → список файлов.
// ---------------------------------------------------------------------------
async function readFilesRecursive(dir, base = "") {
  const out = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out; // папки нет — пусто
  }
  for (const e of entries) {
    if (e.name === ".git" || e.name === ".DS_Store" || e.name === ".zip-staging") continue;
    const abs = path.join(dir, e.name);
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) {
      out.push(...(await readFilesRecursive(abs, rel)));
    } else if (e.isFile()) {
      out.push({ path: rel, abs });
    }
  }
  return out;
}

function slugify(s) {
  const v = String(s)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return v || "site";
}

// ---------------------------------------------------------------------------
//  «Запушить и развернуть»: файлы проекта → GitHub → локальный деплой.
//
//  Тело: { projectId, repo?: "owner/name" | repoName?: string,
//          branch?: string, message?: string }
//  - если repo задан (существующий) — пушем в него;
//  - иначе создаём новый репозиторий под именем проекта;
//  - после пуша обновляем project.repoUrl (GitHub = источник/бэкап) и
//    запускаем деплой по месту (source:"local") — приватный репозиторий не
//    блокирует публикацию, т.к. воркер не клонирует, а собирает локальную папку.
// ---------------------------------------------------------------------------
async function pushProject(req, res) {
  const { projectId } = req.body;
  if (!projectId) return res.status(400).json({ error: "Не указан projectId." });

  const project = await prisma.project.findFirst({ where: { id: projectId, ownerId: req.user.id } });
  if (!project) return res.status(404).json({ error: "проект не найден" });

  const cred = await requireCred(req, res);
  if (!cred) return;

  const projectDir = path.join(config.sitesRoot, projectId);
  const files = await readFilesRecursive(projectDir);
  if (files.length === 0) {
    return res.status(400).json({
      error: "В проекте нет файлов. Сначала сохраните сайт из чата (файлы попадают в папку проекта), затем запушите.",
    });
  }

  const { repo, repoName, branch: branchArg, message } = req.body;
  let owner;
  let name;
  let branch;

  if (repo && typeof repo === "string" && repo.includes("/")) {
    const parts = repo.split("/").map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2) {
      return res.status(400).json({ error: "repo должен быть вида owner/name." });
    }
    [owner, name] = parts;
    const existing = await gh.getRepo(cred.token, owner, name);
    branch = branchArg || existing.default_branch;
  } else {
    const newName = (typeof repoName === "string" && repoName.trim()) || slugify(project.name);
    const created = await gh.createRepo(cred.token, {
      name: newName,
      description: `Сайт, собранный в чате NeoBrain: ${project.name}`,
      private: false,
    });
    [owner, name] = created.full_name.split("/");
    branch = branchArg || created.default_branch;
  }

  // Последовательно пушим файлы (создание/обновление по sha).
  let pushed = 0;
  const commitMessage = message || `Сайт NeoBrain: ${project.name} (деплой из чата)`;
  for (const f of files) {
    let content;
    try {
      content = await fs.readFile(f.abs, "utf8");
    } catch {
      continue; // бинарный/нечитаемый — пропускаем (GitHub contents — текстовые файлы)
    }
    const sha = await gh.getFileSha(cred.token, owner, name, f.path, branch);
    await gh.putFile(cred.token, owner, name, f.path, content, {
      message: commitMessage,
      branch,
      sha: sha || undefined,
    });
    pushed += 1;
  }

  const repoUrl = `https://github.com/${owner}/${name}.git`;
  const htmlUrl = `https://github.com/${owner}/${name}`;

  await prisma.project.update({
    where: { id: project.id },
    data: { repoUrl, status: "deploying", lastError: null },
  });
  const taskId = await addJob("deploy", { projectId: project.id, source: "local" });

  res.status(202).json({
    ok: true,
    task_id: taskId,
    queue: "deploy",
    pushed,
    repo: `${owner}/${name}`,
    html_url: htmlUrl,
    repoUrl,
    branch,
  });
}

module.exports = {
  status,
  authUrl,
  callback,
  saveToken,
  disconnect,
  repos,
  branches,
  createRepo,
  pushProject,
};
