// =============================================================================
//  ДАШБОРД АДМИНА: агрегация расходов токенов.
//  GET /api/admin/billing?from=YYYY-MM-DD&to=YYYY-MM-DD
//  Возвращает:
//    - byDay   : расходы по дням (для графика)
//    - byModel : расходы по моделям (какая модель сколько «съела»)
//    - byProject: топ проектов по расходам
//    - totals  : итоги (₽, число задач, доля из кэша)
// =============================================================================
const os = require("os");
const { execFile } = require("child_process");
const prisma = require("../db");
const { queues } = require("../queue");

async function billing(req, res) {
  const to = req.query.to ? new Date(req.query.to) : new Date();
  const from = req.query.from
    ? new Date(req.query.from)
    : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // по умолчанию 30 дней

  // Тянем логи за период и агрегируем в JS (просто и наглядно для обучения;
  // на больших объёмах вынести в SQL GROUP BY / materialized view).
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

  // Преобразуем в отсортированные массивы (удобно для Chart.js).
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

// --- Мониторинг VPS: реальные CPU/RAM/диск, без внешних зависимостей ---
// CPU — через os.loadavg() (load average, не "% занятости", но это
// стандартная и честная метрика нагрузки на Linux без сторонних пакетов).
// RAM — os.totalmem()/os.freemem() (учитывает ВЕСЬ хост, не только контейнер
// web — контейнер делит память с хостом, поэтому это релевантная цифра для
// "сколько VPS в целом ещё может выдержать").
// Диск — реального Node-API нет, поэтому единственный честный источник —
// `df` (shell out, как это уже принято в этом проекте для git/gh).
function diskUsage(mountPoint = "/") {
  return new Promise((resolve) => {
    execFile("df", ["-P", "-k", mountPoint], { timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      const lines = stdout.trim().split("\n");
      const cols = lines[lines.length - 1].split(/\s+/);
      // Filesystem 1K-blocks Used Available Use% Mounted
      const totalKb = Number(cols[1]);
      const usedKb = Number(cols[2]);
      const availKb = Number(cols[3]);
      if (!totalKb) return resolve(null);
      resolve({
        totalGb: Math.round((totalKb / 1024 / 1024) * 10) / 10,
        usedGb: Math.round((usedKb / 1024 / 1024) * 10) / 10,
        availGb: Math.round((availKb / 1024 / 1024) * 10) / 10,
        usedPercent: Math.round((usedKb / totalKb) * 100),
      });
    });
  });
}

async function resources(_req, res) {
  const [load1, load5, load15] = os.loadavg();
  const cpuCount = os.cpus().length;
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const disk = await diskUsage("/");

  res.json({
    cpu: {
      cores: cpuCount,
      loadAvg1m: Math.round(load1 * 100) / 100,
      loadAvg5m: Math.round(load5 * 100) / 100,
      loadAvg15m: Math.round(load15 * 100) / 100,
      // Грубая оценка "% загрузки" из load average относительно числа ядер —
      // load average не 0..100%, поэтому это только ориентир, не точный %.
      approxPercent: Math.min(100, Math.round((load1 / cpuCount) * 100)),
    },
    memory: {
      totalGb: Math.round((totalMem / 1024 ** 3) * 10) / 10,
      usedGb: Math.round((usedMem / 1024 ** 3) * 10) / 10,
      freeGb: Math.round((freeMem / 1024 ** 3) * 10) / 10,
      usedPercent: Math.round((usedMem / totalMem) * 100),
    },
    disk,
    uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
  });
}

// Состояние очередей BullMQ для админки.
async function queuesStatus(req, res) {
  const names = { deploy: "deploy", seoAudit: "seo-audit", learnCheck: "learn-check", gameRelease: "game-release" };
  const out = {};
  for (const [key, name] of Object.entries(names)) {
    const q = queues[key];
    if (!q) continue;
    try {
      const counts = await q.getJobCounts("waiting", "active", "completed", "failed", "delayed");
      out[name] = { ...counts, oldestWaitingMs: 0 };
      if (counts.waiting > 0) {
        const waiting = await q.getWaiting(0, 0);
        if (waiting.length) out[name].oldestWaitingMs = Date.now() - Number(waiting[0].timestamp || Date.now());
      }
    } catch (e) {
      out[name] = { error: e.message };
    }
  }
  try {
    const failed = await queues.deploy.getJobs(["failed"], 0, 4, true);
    out.deploy.recentFailed = failed.map((j) => ({
      id: j.id,
      projectId: j.data && j.data.projectId,
      reason: String(j.failedReason || "").slice(0, 200),
      at: j.finishedOn || j.timestamp,
    }));
  } catch (e) { /* ignore */ }
  res.json({ ok: true, ts: new Date().toISOString(), queues: out });
}

module.exports = {
  queuesStatus, billing, resources };
