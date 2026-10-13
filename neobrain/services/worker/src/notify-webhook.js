// =============================================================================
//  WEBHOOK-УВЕДОМЛЕНИЯ О ЗАВЕРШЕНИИ ЗАДАЧ (ТЗ П.5).
//
//  Воркер зовёт notifyTaskDone(...) после успешного/неудачного завершения
//  BullMQ-задачи. Это fire-and-forget: web (необязательная зависимость)
//  получает POST на /api/webhook/task-done и сам шлёт письмо владельцу
//  через SMTP. Никакого Telegram — канал у нас VK + почта.
//
//  Токен TASK_NOTIFY_TOKEN — общий для worker и web (берется из одного .env).
//  Если web недоступен — просто логируем, задачу не роняем.
// =============================================================================
const WEB_INTERNAL_URL = process.env.WEB_INTERNAL_URL || "http://neobrain-web:8080";
const TOKEN = process.env.TASK_NOTIFY_TOKEN || "task-notify-dev";

async function notifyTaskDone({ task, projectId = null, userId = null, status, title, detail = "", url = "" }) {
  try {
    const resp = await fetch(`${WEB_INTERNAL_URL}/api/webhook/task-done`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-task-notify-token": TOKEN,
      },
      body: JSON.stringify({ task, projectId, userId, status, title, detail: String(detail || "").slice(0, 500), url }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      console.warn(`[task-notify] webhook вернул ${resp.status}`);
      return { ok: false, status: resp.status };
    }
    const data = await resp.json().catch(() => ({}));
    console.log(`[task-notify] ${task} → ${status}: mail=${data.mail?.sent ?? "n/a"}${data.mail?.reason ? " (" + data.mail.reason + ")" : ""}`);
    return { ok: true, data };
  } catch (err) {
    // Уведомление — побочный эффект. Сбой не должен ронять задачу.
    console.warn(`[task-notify] web недоступен (${WEB_INTERNAL_URL}): ${err.message}`);
    return { ok: false, error: err.message };
  }
}

module.exports = { notifyTaskDone };
