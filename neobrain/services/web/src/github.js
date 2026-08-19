// =============================================================================
//  GitHub-интеграция для экосистемы NeoBrain / 5MB2 GAMES.
//
//  Ядро идеи платформы: «в чате сделали сайт — взяли и развернули». GitHub
//  здесь — плотная интеграция: подключил аккаунт (OAuth) или персональный токен
//  (PAT), и из чата можно: создать репозиторий, запушить сгенерированный моделью
//  код, развернуть сайт на наш хостинг — GitHub остаётся источником/бэкапом кода.
//
//  Токены храним в Redis: ключ usr:github:{userId} → JSON
//  { token, login, name, avatar, githubId, connectedAt } с TTL (OAuth-токены
//  GitHub живут ~90 дней, TTL 60 дней — заставляем переподключиться заранее).
//  Два режима подключения:
//    1) OAuth (GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET + GITHUB_REDIRECT_URI) —
//       одна кнопка «Подключить GitHub» (scope: repo, read:user, workflow).
//    2) Персональный токен (PAT) через POST /api/github/token — работает и без
//       OAuth-настроек на сервере.
// =============================================================================
const crypto = require("crypto");
const redis = require("./redis");
const config = require("./config");

const GH_API = "https://api.github.com";
const GH_AUTH = "https://github.com/login/oauth/authorize";
const GH_TOKEN = "https://github.com/login/oauth/access_token";

const REDIS_KEY = (userId) => `usr:github:${userId}`;
const REDIS_STATE = (state) => `usr:github:state:${state}`;
const STATE_TTL_SEC = 600; // колбэк OAuth должен прийти за 10 минут
const TOKEN_TTL_SEC = 60 * 60 * 24 * 60; // 60 дней
const SCOPES = ["repo", "read:user", "workflow"];

// ---------------------------------------------------------------------------
//  Внутренний помощник: единый вызов GitHub REST API v3 (Node 18+ fetch).
// ---------------------------------------------------------------------------
async function ghFetch(token, apiPath, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(`${GH_API}${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "NeoBrain-SaaS",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err = new Error(
      (data && typeof data === "object" && data.message) || `GitHub API: ${res.status} ${res.statusText}`
    );
    err.status = res.status;
    err.details = data;
    throw err;
  }
  return data;
}

function enc(s) {
  return encodeURIComponent(String(s));
}

// ---------------------------------------------------------------------------
//  Подключение (OAuth)
// ---------------------------------------------------------------------------
function oauthConfigured() {
  return Boolean(config.github && config.github.clientId && config.github.clientSecret && config.github.redirectUri);
}

// Ссылка на авторизацию GitHub. state содержит userId — по нему на колбэке
// сопоставим ответ GitHub с нашим пользователем (одноразовый, с TTL).
function authUrl(userId) {
  const state = `${userId}:${crypto.randomBytes(8).toString("hex")}`;
  const params = new URLSearchParams({
    client_id: config.github.clientId,
    redirect_uri: config.github.redirectUri,
    scope: SCOPES.join(" "),
    state,
    allow_signup: "true",
  });
  redis.set(REDIS_STATE(state), String(userId), "EX", STATE_TTL_SEC).catch(() => {});
  return `${GH_AUTH}?${params.toString()}`;
}

async function exchangeCode(code) {
  const res = await fetch(GH_TOKEN, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "NeoBrain-SaaS",
    },
    body: JSON.stringify({
      client_id: config.github.clientId,
      client_secret: config.github.clientSecret,
      code,
      redirect_uri: config.github.redirectUri,
    }),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || !data.access_token) {
    const err = new Error(data.error_description || data.error || `GitHub OAuth: ${res.status}`);
    err.status = 400;
    throw err;
  }
  return data.access_token;
}

// Забрать userId по state из OAuth-колбэка (одноразово, сразу удаляем).
async function consumeState(state) {
  const key = REDIS_STATE(state);
  const userId = await redis.get(key);
  if (!userId) return null;
  await redis.del(key);
  return userId;
}

// ---------------------------------------------------------------------------
//  Токены (Redis)
// ---------------------------------------------------------------------------
async function getLogin(token) {
  const user = await ghFetch(token, "/user");
  return {
    login: user.login,
    name: user.name || user.login,
    avatar: user.avatar_url || "",
    githubId: String(user.id),
  };
}

// Сохранить токен пользователя (после OAuth или введённый PAT). Проверяет
// токен живым запросом /user — невалидный не сохранится.
async function setToken(userId, token) {
  const info = await getLogin(token);
  const payload = { ...info, token, connectedAt: Date.now() };
  await redis.set(REDIS_KEY(userId), JSON.stringify(payload), "EX", TOKEN_TTL_SEC);
  return payload;
}

async function getToken(userId) {
  const raw = await redis.get(REDIS_KEY(userId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function clearToken(userId) {
  await redis.del(REDIS_KEY(userId));
}

// ---------------------------------------------------------------------------
//  Репозитории
// ---------------------------------------------------------------------------
async function listRepos(token, { visibility } = {}) {
  const params = new URLSearchParams({
    per_page: "100",
    sort: "updated",
    affiliation: "owner,collaborator",
  });
  if (visibility) params.set("visibility", visibility);
  const repos = await ghFetch(token, `/user/repos?${params.toString()}`);
  return repos.map((r) => ({
    id: r.id,
    name: r.name,
    full_name: r.full_name,
    owner: r.owner.login,
    html_url: r.html_url,
    clone_url: r.clone_url,
    private: r.private,
    description: r.description || "",
    default_branch: r.default_branch || "main",
    updated_at: r.updated_at,
  }));
}

async function getRepo(token, owner, repo) {
  const r = await ghFetch(token, `/repos/${enc(owner)}/${enc(repo)}`);
  return {
    id: r.id,
    full_name: r.full_name,
    html_url: r.html_url,
    clone_url: r.clone_url,
    private: r.private,
    default_branch: r.default_branch || "main",
  };
}

async function listBranches(token, owner, repo) {
  const branches = await ghFetch(token, `/repos/${enc(owner)}/${enc(repo)}/branches?per_page=100`);
  return branches.map((b) => ({ name: b.name, sha: b.commit.sha }));
}

async function createRepo(token, { name, description = "", private: isPrivate = false }) {
  const r = await ghFetch(token, "/user/repos", {
    method: "POST",
    body: { name, description, private: isPrivate, auto_init: true, has_issues: true, has_wiki: false },
  });
  return {
    id: r.id,
    full_name: r.full_name,
    html_url: r.html_url,
    clone_url: r.clone_url,
    private: r.private,
    default_branch: r.default_branch || "main",
  };
}

// sha существующего файла в репо (нужен для обновления через PUT contents),
// либо null, если файла ещё нет.
async function getFileSha(token, owner, repo, filePath, branch) {
  const q = branch ? `?ref=${enc(branch)}` : "";
  try {
    const data = await ghFetch(token, `/repos/${enc(owner)}/${enc(repo)}/contents/${enc(filePath)}${q}`);
    if (Array.isArray(data)) return null; // это директория
    return data.sha || null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

// Создать/обновить файл (PUT contents API). content — строка (utf-8).
async function putFile(token, owner, repo, filePath, content, { message, branch, sha } = {}) {
  const body = {
    message: message || `Update ${filePath}`,
    content: Buffer.from(content, "utf8").toString("base64"),
    ...(branch ? { branch } : {}),
    ...(sha ? { sha } : {}),
  };
  const data = await ghFetch(token, `/repos/${enc(owner)}/${enc(repo)}/contents/${enc(filePath)}`, {
    method: "PUT",
    body,
  });
  return data && data.content
    ? { path: data.content.path, sha: data.content.sha, html_url: data.content.html_url }
    : { path: filePath };
}

// Зарегистрировать push-webhook (автодеплой при пуше — можно включить позже).
async function registerWebhook(token, owner, repo, { url, secret } = {}) {
  const data = await ghFetch(token, `/repos/${enc(owner)}/${enc(repo)}/hooks`, {
    method: "POST",
    body: {
      name: "web",
      active: true,
      events: ["push"],
      config: {
        url,
        content_type: "json",
        ...(secret ? { secret } : {}),
      },
    },
  });
  return { id: data.id, active: data.active, url: data.config && data.config.url };
}

module.exports = {
  oauthConfigured,
  authUrl,
  exchangeCode,
  consumeState,
  getLogin,
  setToken,
  getToken,
  clearToken,
  listRepos,
  getRepo,
  listBranches,
  createRepo,
  getFileSha,
  putFile,
  registerWebhook,
};
