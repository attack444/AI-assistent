// =============================================================================
//  Durable AgentTask runner — выполняется в отдельном agent_worker.
//
//  HTTP-процесс только создаёт задачу и резервирует деньги. Здесь:
//  claim → build context → runAgentLoop → events/DB → release reservation.
// =============================================================================
const path = require("path");
const fs = require("fs/promises");
const prisma = require("./db");
const config = require("./config");
const llm = require("./llm");
const cache = require("./middleware/cache");
const { hasImages } = require("./utils/visionParts");
const { runAgentLoop } = require("./agentOrchestrator");
const { AgentBudget } = require("./agentBudget");
const { AgentTrace } = require("./agentTrace");
const workspaceAccess = require("./utils/workspaceAccess");
const { pickModel: pickModelByTask } = require("./agentModelRouter");
const agentSettingsC = require("./controllers/agentSettingsController");
const llmSettings = require("./llmSettings");
const { buildMessages } = require("./controllers/agentController");
const { snapshotProject, evaluateFileChanges } = require("./agentChanges");
const { commitChanges, ensureGitRepo } = require("./utils/git");
const { appendTaskEvent } = require("./agentEventStore");
const { releaseReservation, refundFreeAttempt } = require("./agentBilling");
const { getRolePack } = require("./agentRolePacks");

const LEASE_MS = Math.max(60_000, Number(process.env.AGENT_TASK_LEASE_MS || 3 * 60 * 1000));
const HEARTBEAT_MS = Math.max(5000, Math.min(60_000, Math.floor(LEASE_MS / 4)));

function eventText(ev) {
  if (!ev || !ev.type) return null;
  if (ev.type === "plan") {
    const steps = Array.isArray(ev.steps) ? ev.steps.length : 0;
    return `[Plan] Составлен план${steps ? ` · шагов: ${steps}` : ""}`;
  }
  if (ev.type === "llm") {
    const tok = (Number(ev.promptTokens) || 0) + (Number(ev.outputTokens) || 0);
    return `[LLM] ${ev.model || "модель"}${tok ? ` · ${tok} токенов` : ""}`;
  }
  if (ev.type === "tool") {
    return `[Tool] ${ev.tool || "tool"} · ${ev.ok === false ? "ошибка" : "OK"}${ev.error ? `: ${String(ev.error).slice(0, 160)}` : ""}`;
  }
  if (ev.type === "verify") {
    const errors = Array.isArray(ev.errors) ? ev.errors.filter(Boolean).slice(0, 3) : [];
    return `[Test] ${ev.ok ? "проверка пройдена" : "найдены замечания"}${errors.length ? `: ${errors.join("; ").slice(0, 240)}` : ""}`;
  }
  if (ev.type === "error") return `[Error] ${String(ev.message || "ошибка").slice(0, 240)}`;
  return null;
}

async function projectDirFor(task) {
  if (!task.projectId) return null;
  const project = await workspaceAccess.roleForProject(task.projectId, task.userId);
  if (!project || !workspaceAccess.atLeast(project.role, "editor")) return null;
  const dir = path.join(config.sitesRoot, project.id);
  const exists = await fs.access(dir).then(() => true).catch(() => false);
  return exists ? dir : null;
}

async function finishTask(task, status, result, model, costRub, { refundAttempt = false, trace = null } = {}) {
  await prisma.agentTask.update({
    where: { id: task.id },
    data: {
      status,
      result: String(result || "").slice(0, 40000),
      model: model || "",
      costRub: Number(costRub || 0),
      reservedRub: 0,
      leaseUntil: null,
      heartbeatAt: null,
      finishedAt: new Date(),
      ...(trace && typeof trace.toJSON === "function" ? { trace: trace.toJSON() } : {}),
    },
  }).catch(() => {});
  // llm.complete(hold) уже списал фактическую стоимость из reservedRub.
  // Возвращаем только остаток hold этой задачи, а не исходную сумму: иначе
  // освобождение одной задачи съедает резерв параллельной.
  const remaining = Math.max(0, Number(task.reservedRub || 0) - Number(costRub || 0));
  const billingUserId = task.billingUserId || task.userId;
  await releaseReservation(billingUserId, remaining, { taskId: task.id, meta: { status } });
  // Возвращаем бесплатную попытку, если задача завершилась НЕ по вине
  // пользователя (сбой модели, ошибки проверок, fileCheck): новичок не должен
  // терять попытку из-за неудачной задачи. Деньги за уже потраченные токены
  // не возвращаются — работа была выполнена. Отмена пользователем — попытка
  // сгорает (иначе можно отменять и перезапускать бесплатно).
  if (refundAttempt && task.freeAttempt) {
    await refundFreeAttempt(billingUserId);
  }
}

function startHeartbeat(taskId, userId) {
  const beat = () => {
    prisma.agentTask.updateMany({
      where: { id: taskId, userId, status: "running" },
      data: { leaseUntil: new Date(Date.now() + LEASE_MS), heartbeatAt: new Date() },
    }).catch(() => {});
  };
  beat();
  const timer = setInterval(beat, HEARTBEAT_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

async function executeAgentTask(taskId, userId) {
  const task = await prisma.agentTask.findFirst({
    where: { id: taskId, userId },
  });
  if (!task) throw new Error("задача не найдена");
  if (task.status !== "queued") {
    return { skipped: true, status: task.status };
  }
  const billingUserId = task.billingUserId || userId;

  const claimed = await prisma.agentTask.updateMany({
    // cancelRequested:false в условии закрывает гонку «пользователь отменил
    // задачу в момент, когда worker уже собирался её взять».
    where: { id: task.id, userId, status: "queued", cancelRequested: false },
    data: {
      status: "running",
      startedAt: new Date(),
      finishedAt: null,
      leaseUntil: new Date(Date.now() + LEASE_MS),
      heartbeatAt: new Date(),
    },
  });
  if (!claimed.count) return { skipped: true, status: "already_claimed" };

  const stopHeartbeat = startHeartbeat(task.id, userId);

  // Проверка отмены не чаще раза в секунду: между итерациями и tool calls
  // это дешёвый SELECT, а не отдельный канал.
  let cancelFlag = false;
  let cancelCheckedAt = 0;
  const shouldStop = async () => {
    if (Date.now() - cancelCheckedAt < 1000) return cancelFlag;
    const row = await prisma.agentTask
      .findFirst({ where: { id: task.id, userId }, select: { cancelRequested: true } })
      .catch(() => null);
    cancelFlag = !!row?.cancelRequested;
    cancelCheckedAt = Date.now();
    return cancelFlag;
  };

  const projectMode = task.mode === "plan" ? "plan" : "build";
  const profileSettings = await agentSettingsC.getUserSettings(userId).catch(() => ({}));
  // Настройки конкретного запуска (legacy /run) перекрывают профиль.
  const taskSettings = task.settings && typeof task.settings === "object" && !Array.isArray(task.settings)
    ? task.settings
    : {};
  const settings = { ...profileSettings, ...taskSettings };
  const internal = llmSettings.get();
  const availableModels = await llm.getModelsStatus().catch(() => null);
  const requestedModel = task.model || settings.model || undefined;
  const modelPick = pickModelByTask({
    taskType: "agent",
    userTier: task.freeAttempt ? "free" : "paid",
    forceModel: requestedModel,
    availableModels,
  });
  const forceModel = requestedModel && (!availableModels || availableModels.some((m) => m.id === requestedModel))
    ? requestedModel
    : modelPick.model;
  const budget = new AgentBudget({
    maxSteps: task.freeAttempt ? 20 : 10000,
    maxDurationMs: 24 * 60 * 60 * 1000,
    maxCostRub: task.freeAttempt ? 5 : Math.max(0.01, Number(task.reservedRub || 0)),
  });
  const trace = new AgentTrace({ userId, projectId: task.projectId, instruction: task.instruction, model: forceModel });
  const base = { taskId: task.id, userId };
  // События одного воркера сериализуем: terminalLogs — JSON-массив, а
  // параллельные read/modify/write могли бы потерять строки.
  let eventChain = Promise.resolve();
  const emit = (type, payload) => {
    const p = eventChain.then(async () => {
      try { await appendTaskEvent({ ...base, type, payload }); } catch (e) {
        console.error("[agent-runner] event:", e.message);
      }
    });
    eventChain = p.catch(() => {});
    return p;
  };

  try {
    await emit("run.started", {
      status: "running",
      text: `[Start] Задача принята · ${projectMode === "plan" ? "только план" : "план и реализация"}`,
      model: forceModel,
    });
    if (!task.freeAttempt) {
      await emit("billing.hold", { text: `[Hold] Зарезервировано ${Number(task.reservedRub || 0).toFixed(2)} ₽` });
    } else {
      await emit("billing.free", { text: "[Free] Бесплатная попытка · списание с баланса не выполняется" });
    }
    await emit("run.thinking", { text: "[Think] Анализ проекта и подготовка контекста…" });

    // Preflight: явно выбранная модель, у которой нет ключа/доступа, не должна
    // стоить пользователю бесплатной попытки. Проверяем до первого LLM-вызова.
    const modelStatus = Array.isArray(availableModels)
      ? availableModels.find((m) => m.id === forceModel)
      : null;
    if (modelStatus && modelStatus.available === false) {
      const reason = modelStatus.reason || "нет доступа к провайдеру";
      const message = `Модель ${forceModel} недоступна: ${reason}`;
      await finishTask(task, "failed", message, forceModel, 0, { refundAttempt: true, trace });
      await emit("run.failed", { status: "failed", error: message, text: `[Error] ${message}` });
      return { ok: false, error: message, status: "failed" };
    }

    const rolePack = getRolePack(task.agentRole);
    const projectDir = await projectDirFor(task);
    const messages = await buildMessages({
      instruction: task.instruction,
      diffText: task.diffText || "",
      attachments: Array.isArray(task.attachments) ? task.attachments : [],
      userId,
      projectId: task.projectId,
      history: Array.isArray(task.history) ? task.history : [],
      settings,
      agentRole: task.agentRole,
    });

    // Кэш: ключ обязан включать модель/режим/роль. Иначе кэш подменяет выбор.
    // Задачи с картинками не кэшируем: data-URL раздувают ключ, а результат
    // обязан зависеть от изображения.
    const withImages = hasImages(messages);
    let cached = null;
    let cacheKey = null;
    if (!withImages) {
      cacheKey = cache.key("agent", {
        model: forceModel,
        mode: projectMode,
        role: task.agentRole,
        messages,
      });
      cached = await cache.get(cacheKey);
    }
    if (cached && cached.text && !cached.text.trim().startsWith("{")) {
      await finishTask(task, "completed", cached.text, cached.model || forceModel, 0, { refundAttempt: true, trace });
      await emit("cache.hit", { status: "completed", text: "[Cache] Ответ найден в кэше · 0 ₽" });
      await emit("run.completed", { status: "completed", text: "[Done] Задача выполнена из кэша", model: cached.model || forceModel });
      return { ok: true, cached: true, status: "completed" };
    }

    const agentProjectDir = projectMode === "plan" ? null : projectDir;
    if (agentProjectDir) await ensureGitRepo(agentProjectDir).catch(console.error);
    const beforeSnapshot = agentProjectDir ? await snapshotProject(agentProjectDir) : null;

    await emit("run.context", { text: "[Context] Контекст проекта собран" });

    const loopResult = await runAgentLoop({
      llm,
      messages,
      projectDir: agentProjectDir,
      userId,
      billingUserId,
      projectId: task.projectId,
      taskId: task.id,
      forceModel,
      temperature: settings.temperature,
      budget,
      trace,
      useStream: false,
      maxAttempts: 25,
      strictValidation: true,
      charge: !task.freeAttempt,
      hold: !task.freeAttempt,
      allowedTools: rolePack.allowedTools,
      shouldStop,
      onEvent: async (ev) => {
        if (ev.type === "tool_call") {
          await emit("tool.started", { text: `[Tool] ${ev.tool || "tool"}…`, tool: ev.tool });
        } else if (ev.type === "tool") {
          const text = `[Tool] ${ev.tool || "tool"} · ${ev.ok === false ? "ошибка" : "OK"}${ev.error ? `: ${String(ev.error).slice(0, 160)}` : ""}`;
          await emit("tool.finished", { text, tool: ev.tool, ok: ev.ok !== false });
        } else if (ev.type === "llm") {
          const tok = (Number(ev.promptTokens) || 0) + (Number(ev.outputTokens) || 0);
          await emit("llm", { text: `[LLM] ${ev.model || "модель"}${tok ? ` · ${tok} токенов` : ""}`, model: ev.model });
          // Фиксируем фактическую стоимость в задаче по ходу выполнения:
          // если worker умрёт, watchdog освободит только остаток hold, а не
          // исходную сумму (иначе пострадает резерв параллельной задачи).
          await prisma.agentTask
            .updateMany({
              where: { id: task.id, userId, status: "running" },
              data: { costRub: Number(budget.costRub || 0) },
            })
            .catch(() => {});
        } else if (ev.type === "plan") {
          await emit("plan", { text: `[Plan] Составлен план · шагов: ${Array.isArray(ev.steps) ? ev.steps.length : 0}` });
        } else if (ev.type === "verify") {
          const errors = Array.isArray(ev.errors) ? ev.errors.filter(Boolean).slice(0, 3) : [];
          await emit("verify", {
            ok: ev.ok !== false,
            text: `[Test] ${ev.ok !== false ? "проверка пройдена" : "найдены замечания"}${errors.length ? `: ${errors.join("; ").slice(0, 240)}` : ""}`,
          });
        } else if (ev.type === "error") {
          await emit("run.error", { text: `[Error] ${String(ev.error || "ошибка").slice(0, 240)}` });
        } else if (ev.type === "patch") {
          await emit("file.changed", { text: `[File] ${ev.path || "файл"} обновлён`, path: ev.path });
        }
      },
    });

    if (loopResult.cancelled) {
      // Отмена пользователем — попытка сгорает (иначе бесплатный перезапуск).
      await finishTask(task, "cancelled", "Задача отменена пользователем", forceModel, budget.costRub, {
        refundAttempt: false,
        trace,
      });
      await emit("run.cancelled", {
        status: "cancelled",
        text: `[Cancel] Задача отменена${Number(budget.costRub || 0) > 0 ? ` · списано ${Number(budget.costRub || 0).toFixed(2)} ₽` : ""}`,
      });
      return { ok: false, cancelled: true, status: "cancelled" };
    }

    if (loopResult.error) {
      await finishTask(task, "failed", loopResult.error, forceModel, budget.costRub, { refundAttempt: true, trace });
      await emit("run.failed", { status: "failed", error: loopResult.error, text: `[Error] ${loopResult.error}` });
      return { ok: false, error: loopResult.error, status: "failed" };
    }

    const fileCheck = await evaluateFileChanges({
      projectDir: agentProjectDir,
      beforeSnapshot,
      instruction: task.instruction,
      loopResult,
    });
    const resultText = fileCheck.incomplete
      ? (loopResult.fullText ? loopResult.fullText + "\n\n" : "") + fileCheck.notice
      : loopResult.fullText;

    if (agentProjectDir && resultText) {
      await commitChanges(agentProjectDir, "Agent: " + task.instruction.slice(0, 50)).catch(console.error);
    }

    const status = fileCheck.incomplete ? "failed" : "completed";
    if (!withImages && !fileCheck.incomplete && !String(resultText || "").trim().startsWith("{")) {
      await cache.set(cacheKey, {
        text: resultText,
        model: loopResult.result?.model || forceModel,
        costRub: budget.costRub,
        completed: true,
      }).catch(() => {});
    }
    await finishTask(task, status, resultText, loopResult.result?.model || forceModel, budget.costRub, {
      // fileCheck не дал «зелёный» — задача failed не по вине пользователя:
      // попытка возвращается.
      refundAttempt: status === "failed",
      trace,
    });
    await emit("run.completed", {
      status,
      text: `[Done] Задача ${fileCheck.incomplete ? "завершена с замечаниями" : "выполнена"} · ${Number(budget.costRub || 0).toFixed(2)} ₽`,
      costRub: budget.costRub,
      changedFiles: fileCheck.changes ? fileCheck.changes.changedFiles : [],
    });
    return { ok: !fileCheck.incomplete, status, text: resultText, costRub: budget.costRub };
  } catch (err) {
    console.error("[agent-runner] fatal:", err.message);
    await finishTask(task, "failed", "Критический сбой выполнения", forceModel, budget.costRub, { refundAttempt: true, trace });
    await emit("run.failed", { status: "failed", error: err.message, text: "[Error] Критический сбой выполнения" });
    return { ok: false, error: err.message, status: "failed" };
  } finally {
    stopHeartbeat();
  }
}

module.exports = { executeAgentTask };
