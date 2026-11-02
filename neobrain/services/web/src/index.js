// =============================================================================
//  Точка входа web-сервиса.
// =============================================================================
const app = require("./app");
const config = require("./config");

// Не даём стартовать в проде с небезопасной конфигурацией.
config.assertSafeConfig();

require("./queueWatchdog").start();
require("./uptimeWatchdog").start();
require("./dailyDigest").start();
require("./siteCare").start();
require("./seoSiteMonitor").start();

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`[web] слушает http://0.0.0.0:${config.port} (env=${config.nodeEnv})`);
});

// --- WebSocket-терминал IDE -------------------------------------------------
// Только чтение логов задачи владельца. Авторизация — та же сессия, что и у
// HTTP (Redis-кука), без отдельного токена в URL.
(function initTerminalWebSocket() {
  try {
    const { WebSocketServer } = require("ws");
    const { loadUser } = require("./middleware/auth");
    const prisma = require("./db");
    const terminalBus = require("./terminalBus");
    const wss = new WebSocketServer({ noServer: true });

    function parseCookies(header) {
      const out = {};
      String(header || "").split(";").forEach((part) => {
        const i = part.indexOf("=");
        if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      });
      return out;
    }

    server.on("upgrade", (req, socket, head) => {
      let url;
      try { url = new URL(req.url, "http://localhost"); } catch { socket.destroy(); return; }
      if (url.pathname !== "/ws/agent/terminal") { socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req, url));
    });

    wss.on("connection", async (ws, req, url) => {
      const taskId = String(url.searchParams.get("task") || "");
      if (!taskId) { ws.close(1008, "task required"); return; }
      try {
        const fakeReq = { cookies: parseCookies(req.headers.cookie), headers: req.headers };
        await new Promise((resolve) => loadUser(fakeReq, {}, resolve));
        if (!fakeReq.user) { ws.close(1008, "auth required"); return; }
        const owned = await prisma.agentTask.findFirst({
          where: { id: taskId, userId: fakeReq.user.id },
          select: { id: true, status: true, result: true, costRub: true, terminalLogs: true },
        });
        if (!owned) { ws.close(1008, "not found"); return; }

        const send = async () => {
          if (ws.readyState !== 1) return;
          const t = await prisma.agentTask.findFirst({
            where: { id: taskId, userId: fakeReq.user.id },
            select: { id: true, status: true, result: true, costRub: true, terminalLogs: true },
          }).catch(() => null);
          if (!t) return;
          ws.send(JSON.stringify({
            type: "terminal",
            task: { id: t.id, status: t.status, result: t.result, costRub: t.costRub, logs: Array.isArray(t.terminalLogs) ? t.terminalLogs : [] },
          }));
        };
        await send();
        const off = terminalBus.subscribeTask(taskId, () => send());
        const heartbeat = setInterval(() => { try { ws.ping(); } catch (_) {} }, 25000);
        ws.on("close", () => { off(); clearInterval(heartbeat); });
        ws.on("error", () => { off(); clearInterval(heartbeat); });
      } catch (err) {
        console.error("[ws] terminal:", err.message);
        try { ws.close(1011, "internal"); } catch (_) {}
      }
    });
  } catch (err) {
    console.error("[ws] terminal init:", err.message);
  }
})();

// После рестарта web-процесса активных агентских задач нет: снимаем заморозку
// и закрываем «running», иначе деньги навсегда останутся в reservedRub.
try {
  const prisma = require("./db");
  prisma.user.updateMany({ where: { reservedRub: { gt: 0 } }, data: { reservedRub: 0 } }).catch(() => {});
  prisma.agentTask.updateMany({ where: { status: "running" }, data: { status: "failed" } }).catch(() => {});
} catch (e) {
  console.error("[web] stale reservation cleanup:", e.message);
}

// -----------------------------------------------------------------------------
//  Фоновый планировщик онбординг-писем (welcome сразу, nudge/upsell по
//  расписанию). Работает, только когда SMTP настроен; иначе письма «ждут»
//  в email_logs со статусом pending и уходят после подключения провайдера.
// -----------------------------------------------------------------------------
const onboardingMail = require("./onboardingMail");
onboardingMail.startScheduler();

// -----------------------------------------------------------------------------
//  Ежедневная сводка расходов на токены по пользователям (ТЗ п.6) в VK.
//  Данные — token_logs (пишет llm.js на каждый запрос), канал — vk.js
//  (Telegram на этом VPS недоступен по сети). Дедуп по Redis на дату.
// -----------------------------------------------------------------------------
const costReport = require("./costReport");
costReport.startCostReporter();

// -----------------------------------------------------------------------------
//  Страховка от "весь сайт лёг из-за одного плохого запроса".
//
//  С Node.js 15+ необработанный reject промиса по умолчанию УБИВАЕТ процесс
//  целиком — а в Express 4 async-роут без try/catch (их в проекте много,
//  например `router.get("/", async (req, res) => {...})`) именно такой reject
//  и порождает при любой сетевой/БД-ошибке внутри. Раньше здесь не было НИ
//  ОДНОГО обработчика — один упавший await валил web-контейнер для ВСЕХ
//  пользователей сразу (лечилось только рестартом Docker), что снаружи
//  выглядит как раз как "то не грузится, то грузится" на случайных страницах.
//
//  unhandledRejection — просто логируем и живём дальше: незакрытому запросу
//  клиент получит таймаут вместо ответа, но остальной сайт продолжает работать.
//  uncaughtException — синхронный краш опаснее (Node.js официально не
//  гарантирует консистентное состояние процесса после него), поэтому логируем
//  и уходим на тот же аккуратный shutdown, что и по SIGTERM — Docker
//  restart-policy поднимет контейнер обратно за секунды, а не роняет его
//  беззвучно до следующего внешнего пинка.
// -----------------------------------------------------------------------------
process.on("unhandledRejection", (reason) => {
  console.error("[web] necaught promise rejection (сервер продолжает работать):", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[web] uncaught exception — аккуратно перезапускаюсь:", err);
  server.close(() => process.exit(1));
  // Если close() зависнет (напр. висящее соединение) — не ждём вечно.
  setTimeout(() => process.exit(1), 5000).unref();
});

// Аккуратное завершение (важно в Docker: не терять запросы при рестарте).
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    console.log(`[web] ${sig} — завершаюсь`);
    server.close(() => process.exit(0));
  });
}
