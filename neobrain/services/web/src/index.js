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
// Transactional outbox: добирает queued-задачи, которые не успели попасть в
// BullMQ (падение web между коммитом статуса и queue.add).
require("./agentOutbox").startOutboxDispatcher();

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

      // CSWSH: браузер присылает Origin на WebSocket-handshake. Пускаем только
      // same-host origin; иначе сторонний сайт мог бы читать терминал с cookie.
      const origin = req.headers.origin;
      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const requestHost = String(req.headers.host || "").toLowerCase();
          if (!requestHost || originHost !== requestHost) {
            socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
          }
        } catch {
          socket.destroy();
          return;
        }
      }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req, url));
    });

    wss.on("connection", async (ws, req, url) => {
      const taskId = String(url.searchParams.get("task") || "");
      const after = Math.max(0, Number(url.searchParams.get("after") || 0) || 0);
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
        // Первое подключение — полный снапшот терминала. Реконнект с after —
        // только пропущенные события из БД, без повторной отрисовки всего лога.
        if (after > 0) {
          const { listTaskEvents } = require("./agentEventStore");
          const missed = await listTaskEvents(taskId, fakeReq.user.id, after, 1000).catch(() => []);
          for (const event of missed || []) {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: "agent_event", event }));
          }
        } else {
          await send();
        }
        const off = after ? () => {} : terminalBus.subscribeTask(taskId, () => send());

        // Durability: worker публикует события в Redis Stream. Подписка
        // работает и когда задача выполняется в отдельном контейнере.
        const IORedis = require("ioredis");
        const config = require("./config");
        const { streamKey } = require("./agentEventStore");
        const sub = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
        let closed = false;
        let lastId = "$";
        (async () => {
          while (!closed) {
            let rows;
            try {
              rows = await sub.xread("BLOCK", 30000, "STREAMS", streamKey(taskId), lastId);
            } catch (err) {
              if (!closed) console.error("[ws] stream read:", err.message);
              break;
            }
            if (!rows) continue;
            for (const [, entries] of rows) {
              for (const [id, fields] of entries) {
                lastId = id;
                const idx = fields.indexOf("event");
                const raw = idx >= 0 ? fields[idx + 1] : null;
                if (!raw || ws.readyState !== 1) continue;
                try {
                  const event = JSON.parse(raw);
                  ws.send(JSON.stringify({ type: "agent_event", event }));
                } catch (err) {
                  console.error("[ws] event parse:", err.message);
                }
              }
            }
          }
        })();

        const heartbeat = setInterval(() => { try { ws.ping(); } catch (_) {} }, 25000);
        const cleanup = () => {
          closed = true;
          off();
          clearInterval(heartbeat);
          sub.quit().catch(() => {});
        };
        ws.on("close", cleanup);
        ws.on("error", cleanup);
      } catch (err) {
        console.error("[ws] terminal:", err.message);
        try { ws.close(1011, "internal"); } catch (_) {}
      }
    });
  } catch (err) {
    console.error("[ws] terminal init:", err.message);
  }
})();

// Durable tasks могут выполняться в отдельном agent_worker. Поэтому web при
// старте НЕ снимает reservedRub и НЕ закрывает running: иначе рестарт web
// обнулит резерв задачи, которая сейчас считается worker'ом.
// Зависшие задачи разбирает watchdog (agent-worker) по lease/heartbeat.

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

// Ежедневная сверка billing ledger (hold/debit/release/topup) с VK-алертом
// при расхождениях; платежи и баланс не меняет.
require("./billingAudit").startBillingAudit();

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
