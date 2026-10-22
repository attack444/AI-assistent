// =============================================================================
//  ОНБОРДИНГ-ПИСЬМА (ТЗ п.2). Цепочка из 3 транзакционных писем:
//
//    welcome   — сразу после регистрации. 3 шага продукта: диалог с агентом,
//                деплой лендинга, SEO-аудит. Ссылка на тарифы.
//    nudge_24h — через 24ч, если пользователь ещё НИ РАЗУ не запустил задачу.
//                Подталкиваем готовым шаблоном (первая задача = первый успех).
//    upsell_3d — через 3 дня, если юзер на Free (нет оплаченной подписки) и
//                при этом «щупал» продукт (были задачи/аудиты). Апселл на
//                Starter — для тех, кто уже увидел ценность.
//
//  Идемпотентность и «отложенная отправка»:
//    - Каждое письмо = запись в таблице email_logs (UNIQUE userId+kind).
//    - welcome ставится СРАЗУ при регистрации (readyAt = now).
//    - nudge/upsell тоже ставятся при регистрации, но с readyAt = +24h / +3d.
//      Планировщик (runScheduled(), вызывается из index.js раз в ~5 минут)
//      отбирает письма с readyAt <= now и status=pending и отправляет.
//    - Если SMTP не настроен — mailer.sendMail() вернёт {sent:false}, статус
//      останется pending, и письмо уйдёт позже, когда провайдер появится.
//    - События-отмены: nudge_24h отменяется (skipped), если юзер к моменту
//      отправки уже запускал задачи; upsell_3d — если подписался.
//
//  Точки входа:
//    - scheduleWelcome(user)   — вызывается из authController.register;
//    - scheduleFollowups(user) — то же самое (ставит nudge/upsell);
//    - runScheduled()          — планировщик (раз в 5 минут из index.js);
//    - startScheduler()        — запуск планировщика из index.js.
// =============================================================================
const prisma = require("./db");
const mailer = require("./mailer");

const BASE_URL = process.env.PUBLIC_BASE_URL || "https://neobrain.site";
const CHAT_URL = BASE_URL + "/neobrain/chat";
const PLANS_URL = BASE_URL + "/neobrain/plans";
const SEOTOOLS_URL = BASE_URL + "/neobrain/seo-tools";

const HOUR = 60 * 60 * 1000;
const DELAYS = {
  nudge_24h: 24 * HOUR,
  upsell_3d: 3 * 24 * HOUR,
};

// Кто платил/подписан — для отмены апселла. Значения ролей — из schema.prisma
// (Role enum: visitor|client|subscriber|admin). Подписка — модель Subscription.
const FREE_ROLES = ["visitor", "client"];

// -----------------------------------------------------------------------------
//  Шаблоны писем. ВАЖНО: стили инлайн (email-клиенты режут <style> в <head>).
//  Ширина ~560px, кнопки — настоящие <a>, текст — простой, без JS.
// -----------------------------------------------------------------------------
function shell(title, innerHtml) {
  return (
    '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>" + title + "</title></head>" +
    '<body style="margin:0;padding:0;background:#0d1117;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#e6edf3;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d1117;"><tr><td align="center" style="padding:32px 16px;">' +
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#161b22;border:1px solid #30363d;border-radius:12px;overflow:hidden;">' +
    '<tr><td style="padding:28px 32px;">' +
    '<div style="font-size:22px;font-weight:700;letter-spacing:.3px;margin-bottom:6px;">🟣 NeoBrain<span style="color:#8b5cf6;">.site</span></div>' +
    innerHtml +
    "</td></tr>" +
    '<tr><td style="padding:18px 32px;border-top:1px solid #21262d;font-size:12px;color:#8b949e;text-align:center;">' +
    "NeoBrain — ИИ-агент для сайтов, текстов и кода · " +
    '<a href="' + BASE_URL + '" style="color:#8b949e;text-decoration:none;">neobrain.site</a>' +
    "</td></tr></table></td></tr></table></body></html>"
  );
}

function buttonHtml(href, label) {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;"><tr><td style="border-radius:8px;background:#8b5cf6;">' +
    '<a href="' + href + '" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">' +
    label + "</a></td></tr></table>"
  );
}

function stepHtml(n, title, text) {
  return (
    '<tr><td style="padding:10px 0;"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">' +
    '<tr><td style="width:36px;vertical-align:top;"><div style="width:28px;height:28px;border-radius:50%;background:#8b5cf6;color:#fff;font-weight:700;font-size:14px;text-align:center;line-height:28px;">' +
    n + "</div></td>" +
    '<td style="padding-left:12px;font-size:14px;line-height:1.5;">' +
    '<div style="font-weight:600;color:#e6edf3;">' + title + "</div>" +
    '<div style="color:#9da7b3;margin-top:2px;">' + text + "</div></td></tr></table></td></tr>"
  );
}

function welcomeHtml(name) {
  const inner =
    '<h1 style="font-size:24px;line-height:1.3;margin:16px 0 8px;">Привет' +
    (name ? ", " + name : "") + "! 👋</h1>" +
    '<p style="font-size:15px;line-height:1.6;color:#c9d1d9;margin:0 0 18px;">' +
    "Вы зарегистрировались на NeoBrain — ИИ-агент, который собирает сайты, правит код и пишет тексты. " +
    "Вот 3 шага, чтобы получить первый результат за 5 минут:</p>" +
    '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 12px;">' +
    stepHtml(1, "Опишите задачу агенту", "Например: «сделай лендинг для онлайн-школы». Агент сам уточнит детали и соберёт сайт.") +
    stepHtml(2, "Задеплойте за минуту", "Привяжите GitHub или просто сгенерируйте сайт прямо в чате — ссылка готова.") +
    stepHtml(3, "Проверьте SEO и опубликуйте", "Встроенный аудит покажет, что поправить, а вы выложите сайт на поддомен.") +
    "</table>" +
    buttonHtml(CHAT_URL, "Открыть чат и попробовать") +
    '<p style="font-size:13px;color:#8b949e;margin:14px 0 0;">Бесплатный баланс 100 ₽ уже начислен. ' +
    '<a href="' + PLANS_URL + '" style="color:#8b5cf6;">Тарифы и лимиты</a></p>';
  return shell("Добро пожаловать в NeoBrain", inner);
}

function nudgeHtml(name) {
  const inner =
    '<h1 style="font-size:22px;line-height:1.3;margin:16px 0 8px;">' +
    (name ? name + ", " : "") + "агент ждёт вашу первую задачу" +
    "</h1>" +
    '<p style="font-size:15px;line-height:1.6;color:#c9d1d9;margin:0 0 12px;">' +
    "Вы зарегистрировались вчера, но пока ни одной задачи. Это нормально — начните с готового шаблона:</p>" +
    '<p style="font-size:14px;line-height:1.6;color:#e6edf3;background:#21262d;border-radius:8px;padding:12px 16px;margin:0 0 6px;">' +
    "«Почини ошибку на странице»</p>" +
    '<p style="font-size:14px;line-height:1.6;color:#e6edf3;background:#21262d;border-radius:8px;padding:12px 16px;margin:6px 0;">' +
    "«Сделай лендинг для онлайн-школы»</p>" +
    '<p style="font-size:14px;line-height:1.6;color:#c9d1d9;margin:10px 0 0;">' +
    "Просто отправьте шаблон в чат — агент сам уточнит детали и сделает. Это бесплатно (стартовый баланс 100 ₽).</p>" +
    buttonHtml(CHAT_URL, "Начать первую задачу");
  return shell("Первый шаг на NeoBrain", inner);
}

function upsellHtml(name) {
  const inner =
    '<h1 style="font-size:22px;line-height:1.3;margin:16px 0 8px;">' +
    (name ? name + ", " : "") + "не тормозите на лимитах 🚀" +
    "</h1>" +
    '<p style="font-size:15px;line-height:1.6;color:#c9d1d9;margin:0 0 12px;">' +
    "За 3 дня вы уже посмотрели, что умеет агент. На бесплатном тарифе лимиты жёсткие — " +
    "на тарифе Starter лимиты выше, свои проекты, приоритетная обработка и деплой без ограничений.</p>" +
    '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 8px;">' +
    stepHtml(1, "Больше задач и токенов", "Хватает и на правки, и на целые лендинги каждый день.") +
    stepHtml(2, "Деплой без ограничений", "Публикуйте сайты на поддомены и подключайте свои домены.") +
    stepHtml(3, "Приоритетная очередь", "Тяжёлые задачи (SEO-аудит, генерация) выполняются быстрее.") +
    "</table>" +
    buttonHtml(PLANS_URL, "Выбрать тариф Starter") +
    '<p style="font-size:13px;color:#8b949e;margin:12px 0 0;">Вы можете в любой момент вернуться на бесплатный тариф.</p>';
  return shell("NeoBrain: тариф Starter", inner);
}

// -----------------------------------------------------------------------------
//  Планирование при регистрации. welcome — сразу; nudge/upsell — в будущее.
// -----------------------------------------------------------------------------
async function scheduleWelcome(userId) {
  if (!userId) return;
  try {
    await prisma.emailLog.create({
      data: { userId, kind: "welcome", readyAt: new Date() },
    });
  } catch (err) {
    // UNIQUE userId+kind — повторная регистрация/вызов не должны ронять флоу.
    if (err && err.code === "P2002") return;
    console.error("[onboarding] scheduleWelcome:", err.message);
  }
}

async function scheduleFollowups(userId) {
  if (!userId) return;
  const now = Date.now();
  for (const [kind, delay] of Object.entries(DELAYS)) {
    try {
      await prisma.emailLog.create({
        data: { userId, kind, readyAt: new Date(now + delay) },
      });
    } catch (err) {
      if (err && err.code === "P2002") continue; // уже запланировано
      console.error("[onboarding] scheduleFollowups:", kind, err.message);
    }
  }
}

// -----------------------------------------------------------------------------
//  Планировщик. Вызывается раз в ~5 минут из index.js. Не блокирует запросы:
//  всю работу выполняем в фоне и проглатываем ошибки.
// -----------------------------------------------------------------------------
async function runScheduled(now = new Date()) {
  const due = await prisma.emailLog.findMany({
    where: { status: "pending", readyAt: { lte: now } },
    include: { user: { select: { id: true, email: true, displayName: true, role: true, subscription: { select: { id: true } } } } },
    take: 100, // порциями, чтобы не съесть память
  });
  if (!due.length) return;

  for (const log of due) {
    const u = log.user;
    try {
      // Без email отправлять нечего (вход через VK/Yandex может быть без почты).
      if (!u || !u.email) {
        await prisma.emailLog.update({ where: { id: log.id }, data: { status: "skipped", error: "no_email" } });
        continue;
      }

      // Отмены.
      if (log.kind === "nudge_24h") {
        const used = await prisma.agentTask.count({ where: { userId: u.id } });
        if (used > 0) {
          await prisma.emailLog.update({ where: { id: log.id }, data: { status: "skipped", error: "already_used" } });
          continue;
        }
      }
      if (log.kind === "upsell_3d") {
        const subscribed = u.role !== "client" && u.role !== "visitor"; // subscriber|admin
        if (subscribed || u.subscription) {
          await prisma.emailLog.update({ where: { id: log.id }, data: { status: "skipped", error: "already_subscribed" } });
          continue;
        }
        const used = await prisma.agentTask.count({ where: { userId: u.id } });
        const audits = await prisma.seoAuditReport.count({ where: { userId: u.id } });
        if (used === 0 && audits === 0) {
          // Не «щупал» продукт — апселл рано, помечаем skipped (не ставим повторно).
          await prisma.emailLog.update({ where: { id: log.id }, data: { status: "skipped", error: "cold" } });
          continue;
        }
      }

      const name = u.displayName || "";
      const payload = {
        to: u.email,
        subject: log.kind === "welcome"
          ? "Добро пожаловать в NeoBrain 🟣"
          : log.kind === "nudge_24h"
            ? "Первый шаг на NeoBrain"
            : "NeoBrain: не тормозите на лимитах",
        html: log.kind === "welcome"
          ? welcomeHtml(name)
          : log.kind === "nudge_24h"
            ? nudgeHtml(name)
            : upsellHtml(name),
      };

      const result = await mailer.sendMail(payload);
      if (result.sent) {
        await prisma.emailLog.update({ where: { id: log.id }, data: { status: "sent", sentAt: new Date() } });
      } else {
        // SMTP не настроен / ошибка провайдера. Статус оставляем pending (уйдёт позже),
        // но копим попытки и не спамим лог.
        await prisma.emailLog.update({
          where: { id: log.id },
          data: { attempts: { increment: 1 }, error: String(result.reason || "").slice(0, 300) },
        });
        if (result.reason === "smtp_not_configured") {
          // Молча ждём подключения SMTP: это ожидаемое состояние, а не сбой.
          continue;
        }
      }
    } catch (err) {
      console.error("[onboarding] досылка письма", log.kind, "не удалась:", err.message);
      await prisma.emailLog
        .update({ where: { id: log.id }, data: { attempts: { increment: 1 }, error: String(err.message || "").slice(0, 300) } })
        .catch(() => {});
    }
  }
}

// Запуск планировщика в фоне: интервал из index.js.
function startScheduler(intervalMs = 5 * 60 * 1000) {
  const timer = setInterval(() => {
    runScheduled().catch((err) => console.error("[onboarding] runScheduled:", err.message));
  }, intervalMs);
  timer.unref(); // не держим процесс ради таймера
  return timer;
}

module.exports = {
  scheduleWelcome,
  scheduleFollowups,
  runScheduled,
  startScheduler,
  // для тестов и для писем вне цепочки (reset password):
  shell,
  welcomeHtml,
  nudgeHtml,
  upsellHtml,
};
