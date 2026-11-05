// =============================================================================
//  WEBHOOK УВЕДОМЛЕНИЙ О ЗАВЕРШЕНИИ ЗАДАЧ (ТЗ П.5).
//
//  Воркер (BullMQ) при успешном/неудачном завершении задачи (деплой,
//  SEO-аудит, релиз) шлёт POST на /api/webhook/task-done. Здесь мы находим
//  владельца (или адресата) и шлём письмо через mailer (SMTP). Сам webhook —
//  внутренний: воркер находится в той же docker-сети и подтверждается
//  межсервисным токеном (TASK_NOTIFY_TOKEN, генерится автоматически в .env,
//  если не задан). Никакого Telegram — по договорённости у нас VK/почта.
//
//  Ошибки не роняют запрос: уведомление — побочный эффект. Если SMTP не
//  настроен, mailer тихо вернёт {sent:false}, и задача уже выполнена.
// =============================================================================
const prisma = require("../db");
const mailer = require("../mailer");
const { sendAdminAlert } = require("../notify");
const crypto = require("crypto");

// Fail closed: никакого дефолтного токена. Если переменная не задана —
// webhook недоступен, а не открыт для фишинговых писем.
const TOKEN = String(process.env.TASK_NOTIFY_TOKEN || "");

// Безопасный HTML: экранируем только потенциально опасные символы.
// Сущности строим через fromCharCode, чтобы в исходнике не было
// текстовых сущностей (их декодирует редактор/загрузчик файла).
const HTML_AMP = String.fromCharCode(38, 97, 109, 112, 59);   // &
const HTML_LT = String.fromCharCode(38, 108, 116, 59);         // <
const HTML_GT = String.fromCharCode(38, 103, 116, 59);         // >
const HTML_QUOT = String.fromCharCode(38, 113, 117, 111, 116, 59); // "
function esc(s) {
  return String(s || "")
    .replace(/&/g, HTML_AMP)
    .replace(/</g, HTML_LT)
    .replace(/>/g, HTML_GT)
    .replace(/\u0022/g, HTML_QUOT);
}

async function taskDone(req, res) {
  // Проверка внутреннего токена ДО любой работы с телом.
  if (!TOKEN || TOKEN.length < 32) {
    return res.status(503).json({ ok: false, error: "task notify not configured" });
  }
  const supplied = String(req.headers["x-task-notify-token"] || "");
  const suppliedBuf = Buffer.from(supplied);
  const tokenBuf = Buffer.from(TOKEN);
  if (suppliedBuf.length !== tokenBuf.length || !crypto.timingSafeEqual(suppliedBuf, tokenBuf)) {
    return res.status(403).json({ ok: false, error: "forbidden" });
  }

  const {
    task, // "deploy" | "seoAudit" | "gameRelease"
    projectId, // string|null
    userId, // string|null (для задач, где адресат известен напрямую)
    status, // "ok" | "error"
    title, // человекочитаемое название задачи
    detail, // краткое описание результата/ошибки
    url, // ссылка на результат (например, /p/<id>/)
  } = req.body || {};

  if (!task || !title) {
    return res.status(400).json({ ok: false, error: "task/title обязательны" });
  }

  try {
    let to = null; // email получателя
    let name = null;

    // 1) Прямой адресат (userId) — например SEO-аудит без проекта.
    if (userId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true, notifyTaskResults: true } });
      if (user) {
        to = user.notifyTaskResults === false ? null : user.email;
        name = user.displayName;
      }
    }

    // 2) Иначе — владелец проекта (для деплоя/аудита по проекту).
    if (!to && projectId) {
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        select: { name: true, owner: { select: { email: true, displayName: true, notifyTaskResults: true } } },
      });
      if (project && project.owner) {
        to = project.owner.notifyTaskResults === false ? null : project.owner.email;
        name = project.owner.displayName;
        if (!name && !title) title = `Проект «${project.name}»`;
      }
    }

    const subject = `${status === "ok" ? "✅" : "❌"} ${title}`;
    const bodyHtml = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
        <h2>${status === "ok" ? "✅ Задача выполнена" : "❌ Задача не выполнена"}</h2>
        <p><b>${esc(title)}</b></p>
        <p>${esc(detail || (status === "ok" ? "Задача успешно завершена." : "При выполнении задачи произошла ошибка."))}</p>
        ${url ? `<p>Результат: <a href="${esc(url)}">${esc(url)}</a></p>` : ""}
        <p style="color:#777;font-size:12px;">NeoBrain — уведомление о фоновой задаче.</p>
      </div>`;

    // Fire-and-forget: webhook отвечает СРАЗУ, отправка письма и VK-алерта —
    // в фоне. Уведомление — побочный эффект, оно не должно блокировать воркер
    // (иначе мёртвый SMTP → timeout 8с в notify-webhook.js → ложные алерты).
    res.json({ ok: true, queued: true });

    setImmediate(async () => {
      try {
        if (to) {
          const mailResult = await mailer.sendMail({
            to,
            subject,
            html: bodyHtml,
            text: bodyHtml.replace(/<[^>]+>/g, " "),
          });
          console.log(`[task-notify] mail → ${to}: sent=${mailResult.sent}${mailResult.reason ? " (" + mailResult.reason + ")" : ""}`);
        }
        if (status === "error") {
          const adminAlert = await sendAdminAlert(
            `⚠️ Задача «${title}» упала: ${String(detail || "").slice(0, 300)}`
          );
          console.log(`[task-notify] adminAlert: vk=${adminAlert.vk?.ok}`);
        }
      } catch (err) {
        console.error("[task-notify] background error:", err.message);
      }
    });
  } catch (err) {
    console.error("[task-notify] ошибка:", err.message);
    return res.json({ ok: false, error: err.message });
  }
}

module.exports = { taskDone };
