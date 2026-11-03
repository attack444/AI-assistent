// =============================================================================
//  HTTP-интерфейс шлюза моделей. Внутри docker-сети слушает порт 8090.
//  Эндпоинты:
//    GET  /health          — проверка «жив ли»
//    GET  /models          — список моделей и цен (для UI/дашборда)
//    POST /quote           — предварительная смета цены ДО запуска задачи
//    POST /complete        — выполнить запрос к модели (с fallback)
//    POST /complete/stream — то же самое, но потоково (SSE)
// =============================================================================
const express = require("express");
const gateway = require("./gateway");
const pricing = require("./pricing");
const { MODELS, TASK_MODEL } = require("./models");

const app = express();
app.use(express.json({ limit: "2mb" }));

// L11-FIX.2: межсервисная авторизация — шлюз доступен ТОЛЬКО с общим bearer-токеном
// (GATEWAY_AUTH_TOKEN из .env). Эндпоинт /health остаётся открытым для healthcheck
// (возвращает только {ok:true}, без данных/действий).
// Токен: сначала Docker Secret (/run/secrets/gateway_auth_token),
// fallback на process.env (для dev / compose).
const { readSecret } = require("./secrets");
const GATEWAY_AUTH_TOKEN = readSecret("GATEWAY_AUTH_TOKEN").trim();
function requireAuth(req, res, next) {
  if (!GATEWAY_AUTH_TOKEN) {
    // Fail-closed: если токен не задан в env — шлюз не принимает запросы на
    // платные эндпоинты (лучше сломать внутренний вызов, чем открыть доступ).
    return res.status(503).json({ ok: false, error: "gateway auth not configured" });
  }
  const auth = req.get("authorization") || "";
  const provided = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const expected = Buffer.from(GATEWAY_AUTH_TOKEN);
  const given = Buffer.from(provided);
  if (expected.length === given.length && require("crypto").timingSafeEqual(expected, given)) {
    return next();
  }
  return res.status(401).json({ ok: false, error: "unauthorized" });
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "llm-gateway" }));

// /models открыт только авторизованным сервисам (web/worker), наружу не публикуется.
// Перед отдачей статуса обновляем реальный баланс DeepInfra (кэш 5 минут):
// web использует available=false как preflight и не списывает попытку зря.
app.get("/models", requireAuth, async (_req, res) => {
  await Promise.all([
    gateway.refreshCatalog().catch(() => {}),
    gateway.refreshDeepInfraBalance().catch(() => {}),
  ]);
  res.json({
    models: MODELS,
    status: gateway.getModelsStatus(),
    taskModel: TASK_MODEL,
    rate: pricing.USD_RUB_RATE,
    markup: pricing.PRICE_MARKUP,
  });
});

// Смета: сколько примерно будет стоить задача. Клиент видит цену до подтверждения.
app.post("/quote", requireAuth, async (req, res) => {
  const { taskType = "default", inputText = "", expectedOutputTokens, forceModel } = req.body || {};
  await gateway.refreshCatalog().catch(() => {});
  const model = gateway.pickModel(taskType, forceModel);
  res.json(pricing.quote(model, inputText, expectedOutputTokens));
});

// Выполнить запрос. Возвращает текст + модель + токены + цену в рублях.
app.post("/complete", requireAuth, async (req, res) => {
  try {
    const { taskType, messages, forceModel, temperature, tools } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ ok: false, error: "messages[] обязателен" });
    }
    await gateway.refreshCatalog().catch(() => {});
    const result = await gateway.complete({ taskType, messages, forceModel, temperature, tools });
    res.json(result);
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

// Потоковая версия /complete — Server-Sent Events. Каждое событие:
//   {type:"delta", model, delta}  — очередной кусок текста
//   {type:"done", model, tier, promptTokens, outputTokens, costRub, usedFallback}
//   {type:"error", error}
app.post("/complete/stream", requireAuth, async (req, res) => {
  const { taskType, messages, forceModel, temperature, tools } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ ok: false, error: "messages[] обязателен" });
  }
  await gateway.refreshCatalog().catch(() => {});
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  try {
    for await (const event of gateway.completeStream({ taskType, messages, forceModel, temperature, tools })) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      if (event.type === "done" || event.type === "error") break;
    }
  } catch (err) {
    res.write(`data: ${JSON.stringify({ type: "error", error: err.message })}\n\n`);
  } finally {
    res.end();
  }
});

const PORT = Number(process.env.GATEWAY_PORT || 8090);
app.listen(PORT, () => {
  console.log(`[llm-gateway] слушает порт ${PORT}`);
  // Прогреваем каталог/баланс до первого запроса /models, чтобы страница
  // выбора модели не ждала внешний DeepInfra API.
  gateway.refreshCatalog().catch((e) => console.warn("[gateway] catalog prewarm:", e.message));
  gateway.refreshDeepInfraBalance().catch((e) => console.warn("[gateway] balance prewarm:", e.message));
});
