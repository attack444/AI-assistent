// =============================================================================
//  ДАШБОРД АДМИНА.
//  GET /api/admin/billing  — агрегации расходов токенов
//  GET /api/admin/health   — CPU / RAM / диск (метрики хоста/контейнера)
//  GET /api/admin/users    — последние зарегистрированные пользователи
//  GET /api/admin/docker   — статус платформенных сервисов (Docker/внутренние)
// =============================================================================
const os = require("os");
const fs = require("fs");
const { execFile } = require("child_process");
const { promisify } = require("util");
const prisma = require("../db");
const config = require("../config");

const execFileAsync = promisify(execFile);

async function billing(req, res) {
  const to = req.query.to ? new Date(req.query.to) : new Date();
  const from = req.query.from
    ? new Date(req.query.from)
    : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const logs = await prisma.tokenLog.findMany({
    where: { createdAt: { gte: from, lte: to } },
    include: { project: { select: { name: true } } },
  });

  const byDay = {};
  const byModel = {};
  const byProject = {};
  let totalRub = 0;
  let cachedCount = 0;

  for (const l of logs) {
    const day = l.createdAt.toISOString().slice(0, 10);
    const rub = Number(l.costRub);
    totalRub += rub;
    if (l.cached) cachedCount++;
    byDay[day] = (byDay[day] || 0) + rub;
    byModel[l.model] = (byModel[l.model] || 0) + rub;
    const pname = l.project?.name || "(без проекта)";
    byProject[pname] = (byProject[pname] || 0) + rub;
  }

  const toSortedArray = (obj) =>
    Object.entries(obj)
      .map(([k, v]) => ({ key: k, rub: Math.round(v * 100) / 100 }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));

  res.json({
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    totals: {
      totalRub: Math.round(totalRub * 100) / 100,
      tasks: logs.length,
      cached: cachedCount,
      cacheHitRate: logs.length ? Math.round((cachedCount / logs.length) * 100) : 0,
    },
    byDay: toSortedArray(byDay),
    byModel: toSortedArray(byModel).sort((a, b) => b.rub - a.rub),
    byProject: toSortedArray(byProject).sort((a, b) => b.rub - a.rub).slice(0, 10),
  });
}

/** Загрузка CPU % по loadavg (1 мин) относительно числа ядер. */
function cpuPercent() {
  const cores = Math.max(os.cpus()?.length || 1, 1);
  const load = os.loadavg()[0] || 0;
  return Math.min(100, Math.round((load / cores) * 100));
}

/** Свободное место на корневом разделе через `df -k`. */
async function diskUsedPercent() {
  try {
    const { stdout } = await execFileAsync("df", ["-k", "/"], { timeout: 3000 });
    const line = stdout.trim().split("\n")[1];
    if (!line) return 0;
    const parts = line.split(/\s+/);
    // df: Filesystem 1K-blocks Used Available Use% Mounted
    const useField = parts.find((p) => p.endsWith("%"));
    if (useField) return Number.parseInt(useField, 10) || 0;
    const used = Number(parts[2]);
    const avail = Number(parts[3]);
    if (used + avail > 0) return Math.round((used / (used + avail)) * 100);
  } catch {
    /* контейнер без df — ниже fallback */
  }
  return 0;
}

async function health(_req, res) {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const ramTotalGb = Math.round((totalBytes / 1e9) * 10) / 10;
  const ramFreeGb = Math.round((freeBytes / 1e9) * 10) / 10;
  const disk = await diskUsedPercent();

  res.json({
    cpuPercent: cpuPercent(),
    ramFreeGb,
    ramTotalGb,
    diskUsedPercent: disk,
    hostname: os.hostname(),
    uptimeSec: Math.round(os.uptime()),
    collectedAt: new Date().toISOString(),
  });
}

/**
 * Последние пользователи + эвристика «подписки»:
 *  - admin/client с балансом > 0 → active
 *  - client с балансом 0, создан < 14 дней → trial
 *  - client старше 14 дней с 0 → expired
 *  - visitor → none
 */
function subscriptionOf(user) {
  const ageMs = Date.now() - new Date(user.createdAt).getTime();
  const days = ageMs / (1000 * 60 * 60 * 24);
  const balance = Number(user.balanceRub) || 0;

  if (user.role === "admin") return "active";
  if (user.role === "client") {
    if (balance > 0) return "active";
    if (days <= 14) return "trial";
    return "expired";
  }
  return "none";
}

function productOf(user) {
  // visitor → аудитория 5mb2; client/admin → NeoBrain SaaS
  return user.role === "visitor" ? "5mb2" : "neobrain";
}

async function users(req, res) {
  const take = Math.min(Number(req.query.limit) || 20, 100);
  const rows = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      email: true,
      displayName: true,
      role: true,
      balanceRub: true,
      createdAt: true,
    },
  });

  res.json({
    users: rows.map((u) => ({
      id: u.id,
      name: u.displayName || u.email.split("@")[0],
      email: u.email,
      registeredAt: u.createdAt.toISOString(),
      subscription: subscriptionOf(u),
      product: productOf(u),
      role: u.role,
      balanceRub: Number(u.balanceRub),
    })),
  });
}

/** Проверка внутреннего HTTP endpoint (таймаут короткий). */
async function pingUrl(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

async function dockerStatus(_req, res) {
  const socketExists = fs.existsSync("/var/run/docker.sock");
  const gatewayOk = await pingUrl(`${config.llmGatewayUrl.replace(/\/$/, "")}/models`);
  // web сам жив — раз отвечаем. postgres/redis косвенно через gateway/health не проверяем жёстко.
  const online = gatewayOk || socketExists || process.env.DOCKER_FORCE_ONLINE === "1";

  res.json({
    online,
    dockerSocket: socketExists,
    services: {
      "llm-gateway": gatewayOk,
    },
    checkedAt: new Date().toISOString(),
  });
}

module.exports = { billing, health, users, dockerStatus };
