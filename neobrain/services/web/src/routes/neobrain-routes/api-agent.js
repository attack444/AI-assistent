// =============================================================================
//  API: AI-агент (compress, quote, run, run/stream, settings, stats, tasks, templates).
// =============================================================================
const {
  express, agentC, agentStatsC, agentSettingsC,
  requireAuth, validate, rateLimit, chatTierGate, enforceTokenQuota, ah,
  requireBalanceIfPaid, requireBalance,
} = require("./_shared");
const router = express.Router();

// compress — сжатие длинного контекста (ПЛАТНАЯ: дёргает LLM и списывает
// balanceRub). Раньше роут был без ограничений: любой зарегистрированный мог
// бесконечно жечь токены и уводить баланс в минус. Теперь как у /agent/run:
// rate-limit + проверка баланса.
// quote — бесплатная смета, модель не дёргает.
// L12-FIX.5: rate-limit по IP — аноним может дёргать /quote без остановки
// (смета хоть и бесплатная, но это лишняя нагрузка на web + шум в логах).
router.post(
  "/agent/compress",
  requireAuth,
  rateLimit({ windowSec: 60, max: 10 }),
  requireBalance(0.01),
  ah(agentC.compress)
);
router.post("/agent/quote", rateLimit({ windowSec: 60, max: 30 }), ah(agentC.quote));

// Пользовательские настройки чата (модель/температура/тон/диалог).
// Чтение доступно любому авторизованному; изменение — только ему.
router.get("/agent/settings", requireAuth, ah(agentSettingsC.getSettings));
router.put("/agent/settings", requireAuth, ah(agentSettingsC.putSettings));

// Основной run (чат с агентом). Гость — 3/день, зарегистрирован — 5/день,
// платный — без счётчика, но денежная квота в месяц (enforceTokenQuota).
router.post(
  "/agent/run",
  chatTierGate,
  requireBalanceIfPaid,
  enforceTokenQuota,
  rateLimit({ windowSec: 60, max: 20 }),
  validate(agentC.runSchema),
  ah(agentC.run)
);
// Потоковая версия (SSE) — тот же контракт, стрим-ответ text/event-stream.
router.post(
  "/agent/run/stream",
  chatTierGate,
  requireBalanceIfPaid,
  enforceTokenQuota,
  rateLimit({ windowSec: 60, max: 20 }),
  validate(agentC.runSchema),
  ah(agentC.runStream)
);

// История задач: список своих и задача по id (только свои).
router.get("/agent/stats", requireAuth, ah(agentStatsC.getStats));
router.post("/agent/tasks", requireAuth, rateLimit({ windowSec: 60, max: 20 }), validate(agentC.createTaskSchema), ah(agentC.createTask));
router.post(
  "/agent/tasks/:id/run",
  requireAuth,
  chatTierGate,
  requireBalanceIfPaid,
  enforceTokenQuota,
  rateLimit({ windowSec: 60, max: 20 }),
  ah(agentC.startTask)
);
router.get("/agent/tasks", requireAuth, ah(agentC.listTasks));
router.post("/agent/tasks/:id/cancel", requireAuth, rateLimit({ windowSec: 60, max: 20 }), ah(agentC.cancelTask));
router.get("/agent/tasks/:id/terminal", requireAuth, ah(agentC.getTaskTerminal));
router.get("/agent/tasks/:id/events", requireAuth, ah(agentC.getTaskEvents));
router.get("/agent/tasks/:id", requireAuth, ah(agentC.getTask));
router.delete("/agent/tasks/:id", requireAuth, ah(agentC.deleteTask));

// Шаблоны типовых задач (стартовые кнопки в чате) — публичный эндпоинт.
router.get("/agent/templates", ah(agentC.listTemplates));

module.exports = router;
