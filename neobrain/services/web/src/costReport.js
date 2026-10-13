// =============================================================================
//  КОСТ-ТРЕКИНГ (ТЗ п.6): ежедневная сводка расходов на токены по пользователям.
//
//  Каждый запрос к ИИ уже пишется в token_logs (см. llm.js): user, model,
//  prompt/output токены, costRub. Здесь мы один раз в сутки собираем их в
//  «сколько каждый пользователь стоил вчера» и шлём сводку админу в VK
//  (единый канал алертов — Telegram на этом VPS не проходит по сети).
//
//  Формат (на основе п.6 ТЗ):
//    «пользователь X потратил 12 ₽ на токены, тариф Free → убыток»
//
//  Дедупликация: ключ Redis cost_report_sent:YYYY-MM-DD. Если контейнер
//  перезапускался и пропустил запуск — отчёт досылается при следующей
//  проверке (самовосстановление, никаких «потерянных дней»).
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");
const { sendAdminAlert } = require("./vk");

// Порог «дорогой» Free-пользователь: если он сжёг токенов больше этой суммы
// за сутки — помечаем как убыточного (тариф Free → тратим на него деньги).
const FREE_DAILY_RUB_ALERT = 10;

// Только эти taskType реально стоят денег (agent, seo-audit, meta-gen и т.д. —
// всё, что ходит в LLM). cached-записи стоят 0 и в расход не идут.
function rubOf(l) {
  return l.cached ? 0 : Number(l.costRub || 0);
}

function userName(u) {
  if (!u) return "без аккаунта";
  return u.displayName || u.email || (u.vkId ? "vk:" + u.vkId : "id:" + String(u.id).slice(0, 8));
}

function planLabel(u) {
  const sub = u && u.subscription;
  if (sub && sub.status === "active" && sub.plan !== "free") return sub.plan;
  return "Free";
}

function fmtRub(v) {
  return (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, "");
}

// Собрать статистику за календарный день (по серверному времени).
async function collectDay(dayStart) {
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const logs = await prisma.tokenLog.findMany({
    where: { createdAt: { gte: dayStart, lt: dayEnd } },
    include: {
      user: { include: { subscription: true } },
    },
  });

  const perUser = new Map();
  let totalRub = 0;
  let totalTasks = 0;
  let cachedTasks = 0;

  for (const l of logs) {
    const rub = rubOf(l);
    totalRub += rub;
    totalTasks++;
    if (l.cached) cachedTasks++;

    const userId = l.userId || "guest";
    if (!perUser.has(userId)) {
      perUser.set(userId, {
        user: l.user,
        rub: 0,
        tasks: 0,
        model: new Map(), // model -> руб
      });
    }
    const row = perUser.get(userId);
    row.rub += rub;
    row.tasks++;
    if (!l.cached) {
      row.model.set(l.model, (row.model.get(l.model) || 0) + rub);
    }
  }

  const users = [...perUser.values()]
    .map((r) => {
      // plan вычисляем один раз: r — это сырая строка агрегации
      // { user, rub, tasks, model }, у неё нет поля plan.
      const plan = planLabel(r.user);
      return {
        name: userName(r.user),
        plan,
        rub: r.rub,
        tasks: r.tasks,
        models: [...r.model.entries()].sort((a, b) => b[1] - a[1]).map(([m, v]) => `${m} ${fmtRub(v)}₽`).join(", "),
        lossy: plan === "Free" && r.rub > FREE_DAILY_RUB_ALERT,
      };
    })
    .sort((a, b) => b.rub - a.rub);

  return {
    date: dayStart.toISOString().slice(0, 10),
    totalRub,
    totalTasks,
    cachedTasks,
    cacheHitRate: totalTasks ? Math.round((cachedTasks / totalTasks) * 100) : 0,
    users,
  };
}

function buildMessage(s) {
  const lines = [];
  lines.push(`💰 Кост-трекинг за ${s.date}`);
  lines.push(`Итого: ${fmtRub(s.totalRub)} ₽ · ${s.totalTasks} задач · кэш-хиты ${s.cacheHitRate}%`);
  lines.push("");

  if (!s.users.length) {
    lines.push("За день не было ни одного обращения к ИИ.");
    return lines.join("\n");
  }

  const top = s.users.slice(0, 8);
  top.forEach((u, i) => {
    const flag = u.lossy ? " ⚠️ убыток (Free)" : "";
    lines.push(
      `${i + 1}. ${u.name} — ${fmtRub(u.rub)} ₽ (${u.tasks} задач, ${u.plan}${flag})` +
        (u.models ? `\n   ${u.models}` : "")
    );
  });

  if (s.users.length > top.length) {
    lines.push(`…и ещё ${s.users.length - top.length} пользователей`);
  }

  const lossyCount = s.users.filter((u) => u.lossy).length;
  if (lossyCount) {
    lines.push("");
    lines.push(
      `⚠️ Free-пользователей, потративших > ${FREE_DAILY_RUB_ALERT} ₽/сутки: ${lossyCount}. ` +
        "Проверь лимиты/модель (см. chatQuota.js) или предложи перейти на тариф."
    );
  }
  return lines.join("\n");
}

// Отправить сводку за вчера (если ещё не отправляли). Вызывается из
// планировщика каждые несколько часов — досылает пропущенное.
async function runDailySummary() {
  try {
    // Вчерашний день: даже если запустились в 00:01, данные за вчера уже полные.
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const dateKey = dayStart.toISOString().slice(0, 10);

    const sentKey = `cost_report_sent:${dateKey}`;
    const already = await redis.get(sentKey).catch(() => null);
    if (already) return { ok: true, skipped: "already_sent", date: dateKey };

    const stats = await collectDay(dayStart);
    const message = buildMessage(stats);

    const sent = await sendAdminAlert(message);
    if (sent.ok) {
      await redis.set(sentKey, "1", "EX", 4 * 86400).catch(() => {});
      return { ok: true, date: dateKey, message };
    }
    // VK не настроен/недоступен — не ставим флаг, попробуем позже.
    return { ok: false, date: dateKey, reason: sent.error || "vk_failed", message };
  } catch (err) {
    console.error("[costReport] runDailySummary:", err.message);
    return { ok: false, error: err.message };
  }
}

// Планировщик: проверяем каждые 6 часов (досыл пропущенного + отправка
// «вчерашнего» дня в первой же проверке после полуночи).
function startCostReporter(intervalMs = 6 * 60 * 60 * 1000) {
  const timer = setInterval(() => {
    runDailySummary().catch((e) => console.error("[costReport] планировщик:", e.message));
  }, intervalMs);
  timer.unref();

  // Первый запуск чуть позже старта (даём БД/Redis подняться), потом — по таймеру.
  const first = setTimeout(() => {
    runDailySummary().catch((e) => console.error("[costReport] первый запуск:", e.message));
  }, 90 * 1000);
  first.unref();

  console.log(`[costReport] планировщик сводки запущен (интервал ${Math.round(intervalMs / 3600000)} ч)`);
  return timer;
}

module.exports = { runDailySummary, startCostReporter, collectDay, buildMessage };
