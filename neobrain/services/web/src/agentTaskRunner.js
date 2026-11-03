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
const { runAgentLoop } = require("./agentOrchestrator");
const { AgentBudget } = require("./agentBudget");
const { AgentTrace } = require("./agentTrace");
const { pickModel: pickModelByTask } = require("./agentModelRouter");
const agentSettingsC = require("./controllers/agentSettingsController");
const llmSettings = require("./llmSettings");
const { buildMessages } = require("./controllers/agentController");
const { snapshotProject, evaluateFileChanges } = require("./agentChanges");
const { commitChanges, ensureGitRepo } = require("./utils/git");
const { appendTaskEvent } = require("./agentEventStore");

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
  const project = await prisma.project.findFirst({
    where: { id: task.projectId, ownerId: task.userId },
    select: { id: true },
  });
  if (!project) return null;
  const dir = path.join(config.sitesRoot, project.id);
  const exists = await fs.access(dir).then(() => true).catch(() => false);
  return exists ? dir : null;
}

async function releaseReservation(userId, amount = null) {
  if (!userId) return;
  if (amount != null) {
    await prisma.$executeRaw`
      UPDATE "users"
      SET "reservedRub" = GREATEST(0, "reservedRub" - ${Number(amount)}::numeric)
      WHERE "id" = ${userId}
    `.catch(() => {});
    return;
  }
  await prisma.user.updateMany({ where: { id: userId }, data: { reservedRub: 0 } }).catch(() => {});
}

async function refundFreeAttempt(userId) {
  if (!userId) return;
  await prisma.user.updateMany({ where: { id: userId }, data: { freeAttemptsLeft: { increment: 1 } } }).catch(() => {});
}

async function finishTask(task, status, result, model, costRub) {
  await prisma.agentTask.update({
    where: { id: task.id },
    data: {
      status,
      result: String(result || "").slice(0, 40000),
      model: model || "",
      costRub: Number(costRub || 0),
      reservedRub: 0,
      finishedAt: new Date(),
    },
  }).catch(() => {});
  await releaseReservation(task.userId, Number(task.reservedRub || 0));
}

async function executeAgentTask(taskId, userId) {
  const task = await prisma.agentTask.findFirst({
    where: { id: taskId, userId },
  });
  if (!task) throw new Error("задача не найдена");
  if (task.status !== "queued") {
    return { skipped: true, status: task.status };
  }

  const claimed = await prisma.agentTask.updateMany({
    where: { id: task.id, userId, status: "queued" },
    data: { status: "running", startedAt: new Date(), finishedAt: null, cancelRequested: false },
  });
  if (!claimed.count) return { skipped: true, status: "already_claimed" };

  const projectMode = task.mode === "plan" ? "plan" : "build";
  const settings = await agentSettingsC.getUserSettings(userId).catch(() => ({}));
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
    maxSteps: 10000,
    maxDurationMs: 24 * 60 * 60 * 1000,
    maxCostRub: task.freeAttempt ? 1e9 : Math.max(0.01, Number(task.reservedRub || 0)),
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

    const projectDir = await projectDirFor(task);
    const messages = await buildMessages({
      instruction: task.instruction,
      diffText: "",
      attachments: [],
      userId,
      projectId: task.projectId,
      history: [],
      settings,
    });

    // Кэш: ключ обязан включать модель/режим/роль. Иначе кэш подменяет выбор.
    const cacheKey = cache.key("agent", {
      model: forceModel,
      mode: projectMode,
      role: task.agentRole,
      messages,
    });
    const cached = await cache.get(cacheKey);
    if (cached && cached.text && !cached.text.trim().startsWith("{")) {
      await finishTask(task, "completed", cached.text, cached.model || forceModel, 0);
      // Кэш не стоил модели — бесплатную попытку возвращаем.
      if (task.freeAttempt) await refundFreeAttempt(task.userId);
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
      projectId: task.projectId,
      forceModel,
      temperature: settings.temperature,
      budget,
      trace,
      useStream: false,
      maxAttempts: 25,
      strictValidation: true,
      charge: !task.freeAttempt,
      hold: !task.freeAttempt,
      onEvent: async (ev) => {
        if (ev.type === "tool_call") {
          await emit("tool.started", { text: `[Tool] ${ev.tool || "tool"}…`, tool: ev.tool });
        } else if (ev.type === "tool") {
          const text = `[Tool] ${ev.tool || "tool"} · ${ev.ok === false ? "ошибка" : "OK"}${ev.error ? `: ${String(ev.error).slice(0, 160)}` : ""}`;
          await emit("tool.finished", { text, tool: ev.tool, ok: ev.ok !== false });
        } else if (ev.type === "llm") {
          const tok = (Number(ev.promptTokens) || 0) + (Number(ev.outputTokens) || 0);
          await emit("llm", { text: `[LLM] ${ev.model || "модель"}${tok ? ` · ${tok} токенов` : ""}`, model: ev.model });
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

    if (loopResult.error) {
      await finishTask(task, "failed", loopResult.error, forceModel, budget.costRub);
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
    if (!fileCheck.incomplete && !String(resultText || "").trim().startsWith("{")) {
      await cache.set(cacheKey, {
        text: resultText,
        model: loopResult.result?.model || forceModel,
        costRub: budget.costRub,
        completed: true,
      }).catch(() => {});
    }
    await finishTask(task, status, resultText, loopResult.result?.model || forceModel, budget.costRub);
    await emit("run.completed", {
      status,
      text: `[Done] Задача ${fileCheck.incomplete ? "завершена с замечаниями" : "выполнена"} · ${Number(budget.costRub || 0).toFixed(2)} ₽`,
      costRub: budget.costRub,
      changedFiles: fileCheck.changes ? fileCheck.changes.changedFiles : [],
    });
    return { ok: !fileCheck.incomplete, status, text: resultText, costRub: budget.costRub };
  } catch (err) {
    console.error("[agent-runner] fatal:", err.message);
    await finishTask(task, "failed", "Критический сбой выполнения", forceModel, budget.costRub);
    await emit("run.failed", { status: "failed", error: err.message, text: "[Error] Критический сбой выполнения" });
    return { ok: false, error: err.message, status: "failed" };
  }
}

module.exports = { executeAgentTask };
