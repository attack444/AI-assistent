// =============================================================================
//  AI-АГЕНТ: правки кода через diff + прозрачная стоимость + живой диалог.
//
//  Поток:
//    1) /api/agent/quote  — считаем цену задачи ДО запуска (клиент подтверждает).
//    2) /api/agent/run    — собираем контекст (git diff/файлы/историю диалога),
//       вызываем модель через gateway, списываем деньги, логируем расход.
//
//  Диалог: клиент присылает `history` — прошлые сообщения (роль+текст).
//  Сервер собирает [system, ...history, новое сообщение] и отдаёт модели,
//  поэтому чат помнит контекст (многоходовость), а не отвечает на каждый
//  запрос «с нуля». Число запоминаемых сообщений — во внутренних настройках.
//
//  Настройки: внутренние (админ) + пользовательские (см. agentSettingsController)
//  влияют на модель, температуру и стиль ответа.
// =============================================================================
const path = require("path");
const fs = require("fs");
const { z } = require("zod");
const llm = require("../llm");
const cache = require("../middleware/cache");
const config = require("../config");
const prisma = require("../db");
const { collectDiff, diffToPrompt } = require("../utils/diff");
const { runTool } = require("../agentTools");
const mcp = require("../mcpClient");
const gitUtils = require("../utils/git");
const { AgentBudget } = require("../agentBudget");
const { AgentTrace } = require("../agentTrace");
const { pickModel: pickModelByTask } = require("../agentModelRouter");
const { forceModelForTier } = require("../middleware/chatQuota");
const { recordEvent } = require("../utils/analytics");
const llmSettings = require("../llmSettings");
const agentSettingsC = require("./agentSettingsController");

// Вложение файла из "скрепки" в чате — только текстовые файлы (код/конфиги),
// без изображений: модель их не видит (нет мультимодального провайдера в
// gateway), обманывать пользователя фальшивым "анализом картинки" не будем.
const attachmentSchema = z.object({
  name: z.string().min(1).max(200),
  content: z.string().max(50_000), // ~50 КБ на файл — щедро для конфига/кода, дорого для модели
});

const runSchema = z.object({
  projectId: z.string().uuid().optional(),
  instruction: z.string().min(3, "опиши задачу"),
  // Для diff-режима: либо projectId СВОЕГО проекта (diff соберём на сервере),
  // либо готовый diff-текст, либо вложенные файлы. Произвольный путь к
  // каталогу на сервере от клиента НЕ принимаем — это позволило бы читать
  // git diff любого репозитория на диске.
  diffText: z.string().optional(),
  attachments: z.array(attachmentSchema).max(5).optional(),
  // История диалога: прошлые реплики (роль + текст) — для многоходовости.
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(20000),
      })
    )
    .max(40)
    .optional(),
  // Персональные настройки на этот запрос (перекрывают сохранённые в профиле).
  settings: z
    .object({
      model: z.enum(["deepseek-chat", "claude-3-5-sonnet"]).optional(),
      temperature: z.number().min(0).max(2).optional(),
      tone: z.enum(["assistant", "engineer"]).optional(),
      dialogue: z.boolean().optional(),
    })
    .optional(),
});

// projectId → каталог репозитория на диске (см. SITES_ROOT в services/worker).
// Только для СВОИХ проектов — иначе один клиент мог бы читать diff чужого
// проекта, просто угадав/подсмотрев чужой projectId.
async function resolveOwnedRepoDir(projectId, userId) {
  if (!projectId || !userId) return null;
  const project = await prisma.project.findFirst({ where: { id: projectId, ownerId: userId } });
  if (!project) return null;
  const dir = path.join(config.sitesRoot, projectId);
  const hasGit = await fs.promises.access(path.join(dir, ".git")).then(() => true).catch(() => false);
  return hasGit ? dir : null;
}

function attachmentsToPrompt(attachments) {
  if (!attachments || !attachments.length) return "";
  return (
    "\n\nПриложенные файлы (для контекста):\n" +
    attachments.map((a) => `### Файл: ${a.name}\n\`\`\`\n${a.content}\n\`\`\``).join("\n\n")
  );
}

// Системный промпт — понятный, человеческий. Отвечай обычным текстом/markdown;
// diff — ТОЛЬКО когда задача про правку кода, и в блоке ```diff. Раньше промпт
// требовал отвечать патчем всегда, из-за чего даже «привет» превращался в
// бессвязный псевдо-diff (см. замер: guest-ответ модели на приветствие).
function systemPromptFor(tone, hasCodeContext, mcpTools = []) {
  const base =
    tone === "engineer"
      ? "Ты — лаконичный senior-инженер в чате NeoBrain. Отвечай по делу, без воды, на русском языке."
      : "Ты — дружелюбный и аккуратный ИИ-ассистент NeoBrain. Отвечаешь понятным русским языком, как живой собеседник.";
  const codeRules =
    "Если задача связана с изменением кода, приложи готовую правку отдельным блоком в ```diff. " +
    "Простые вопросы и объяснения оформляй обычным текстом или markdown (заголовки, списки, код в ```).";
  
  let mcpRules = "";
  if (mcpTools && mcpTools.length > 0) {
    mcpRules = "\n\nДоступные MCP-инструменты (внешние серверы):\n" +
      mcpTools.map(t => `- ${'${t.name}'}: ${'${t.description}'} (вызов: {"tool": "mcp__${t.server}__${t.name}", "args": {...}})`).join("\n");
  }

  const toolRules = hasCodeContext
    ? "\n\nУ тебя есть доступ к файлам проекта. Если тебе нужно найти, прочитать, посмотреть или изменить файл, верни СТРОГО JSON без markdown-оберток:\n" +
      '{"tool": "search_files", "args": {"query": "текст для поиска"}}\n' +
      '{"tool": "read_file", "args": {"path": "путь/к/файлу"}}\n' +
      '{"tool": "list_files", "args": {"path": "."}}\n' +
      '{"tool": "edit_file", "args": {"path": "путь/к/файлу", "old_string": "старый код", "new_string": "новый код"}}\n' +
      '{"tool": "write_file", "args": {"path": "путь/к/файлу", "content": "полный новый код"}}\n' +
      '{"tool": "create_plan", "args": {"steps": ["шаг 1", "шаг 2", "шаг 3"]}}\n' +
      '{"tool": "test_site", "args": {"html_file": "index.html"}}\n' +
      '{"tool": "web_search", "args": {"query": "текст запроса"}}\n' +
      '{"tool": "remember", "args": {"content": "факт о проекте", "category": "fact"}}\n' +
      "ВАЖНО: Если клиент сообщает важную информацию о проекте (дизайн, предпочтения, ограничения), сохрани это через remember.\n" +
      "ВАЖНО: Если задача сложная (больше 2 шагов), сначала вызови create_plan, чтобы показать план. После изменения HTML/JS обязательно вызови test_site, чтобы проверить, что страница работает без ошибок. Если тест упал — исправь ошибки и вызови test_site снова. Если нужна актуальная информация, документация или примеры кода — используй web_search.\n" +
      "После вызова инструмента ты получишь результат. Когда задача будет выполнена, верни обычный текстовый ответ."
    : "";

  return `${base} ${codeRules}${toolRules}${mcpRules}` + (hasCodeContext ? " Пользователь прислал изменения кода (diff) — учти их в ответе." : "");
}

// Построить сообщения для модели: system + история диалога + новый запрос
// (с diff/вложениями). Возвращает массив сообщений для gateway.
async function buildMessages({ instruction, diffText, attachments, userId, projectId, history, settings }) {
  const ownedRepoDir = await resolveOwnedRepoDir(projectId, userId);
  let userContent;
  if (ownedRepoDir) {
    const diff = await collectDiff(ownedRepoDir); // берём git diff из репозитория
    userContent = diffToPrompt(diff, instruction);
  } else if (diffText) {
    userContent = diffToPrompt({ files: [{ file: "changes", status: "M", patch: diffText }] }, instruction);
  } else {
    userContent = `Задача: ${instruction}`;
  }
  userContent += attachmentsToPrompt(attachments);

  // Загружаем долговременную память проекта
  let projectMemoryPrompt = "";
  if (projectId) {
    try {
      const memories = await prisma.projectMemory.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, take: 20 });
      if (memories.length > 0) {
        projectMemoryPrompt = "\n\nКОНТЕКСТ ПРОЕКТА (из памяти):\n" + memories.map(m => "- " + m.content).join("\n");
      }
    } catch (e) { console.error("[agent] memory load error:", e.message); }
  }

  const internal = llmSettings.get();
  const tone = settings?.tone || internal.systemPreset;
  const hasCodeContext = Boolean(ownedRepoDir || diffText);
  const mcpTools = await mcp.listAllTools().catch(() => []);
  const system = (internal.systemPromptOverride || systemPromptFor(tone, hasCodeContext, mcpTools)) + projectMemoryPrompt;

  const messages = [{ role: "system", content: system }];

  // История диалога: учитываем и внутреннюю настройку, и персональную.
  const dialogue = typeof settings?.dialogue === "boolean" ? settings.dialogue : internal.dialogueEnabled;
  if (dialogue && internal.maxHistoryMessages > 0 && Array.isArray(history) && history.length) {
    messages.push(...history.slice(-internal.maxHistoryMessages));
  }
  messages.push({ role: "user", content: userContent });
  return messages;
}

// Какая модель ответит: гость/бесплатный → FREE_TIER_MODEL (настройка),
// платный → выбор пользователя из профиля или внутренняя по умолчанию.
async function resolveModel(req) {
  const forced = forceModelForTier(req); // guest/free
  if (forced) return forced;
  const user = await agentSettingsC.getUserSettings(req.user?.id);
  const internal = llmSettings.get();
  return (req.body?.settings?.model) || user.model || internal.agentModel || undefined;
}

// «Температура» генерации: настройка запроса > профиль пользователя > внутренняя.
// Проверка: доступна ли выбранная пользователем модель сейчас?
// Возвращает { ok: true } или { ok: false, available: [...] }.
// Учитывает только ЯВНЫЙ выбор (forceModel). Если модель не выбрана — ок.
async function checkModelAvailable(forceModel) {
  if (!forceModel) return { ok: true };
  const status = await llm.getModelsStatus().catch(() => null);
  if (!status) return { ok: true }; // gateway недоступен — не блокируем
  const found = status.find((s) => s.id === forceModel);
  if (!found) return { ok: true }; // неизвестная модель — пропускаем (gateway сам разберётся)
  if (found.available === false) {
    return {
      ok: false,
      reason: found.reason,
      available: status.filter((s) => s.available !== false).map((s) => ({ id: s.id })),
    };
  }
  return { ok: true };
}

async function resolveTemperature(req) {
  const fromReq = req.body?.settings?.temperature;
  if (typeof fromReq === "number") return fromReq;
  const user = await agentSettingsC.getUserSettings(req.user?.id);
  const internal = llmSettings.get();
  return typeof user.temperature === "number" ? user.temperature : internal.temperature;
}

// Смета цены (для кнопки «Показать цену» перед запуском).
async function quote(req, res) {
  const { instruction = "", diffText = "", attachments = [] } = req.body || {};
  const attachmentsText = (attachments || []).map((a) => a.content || "").join("\n");
  const q = await llm.quote({
    taskType: "agent",
    inputText: `${instruction}\n${diffText}\n${attachmentsText}`,
    expectedOutputTokens: 1500,
  });
  res.json(q);
}

// Сохранить выполненную задачу агента в историю («что я уже сделал» в кабинете).
// Пишем только для вошедших (userId != null) и только при живом вызове модели
// (кэш-хит не создаёт новую задачу — она уже сохранена при первом запуске).
// Ошибка записи не должна ронять сам запрос агента: это вспомогательное
// действие, а не часть основного биллинга.
async function saveAgentTask({ userId, projectId, instruction, result, model, costRub, cached = false }) {
  if (!userId || !instruction) return;
  try {
    await prisma.agentTask.create({
      data: {
        userId,
        projectId: projectId || null,
        taskType: "agent",
        instruction: String(instruction).slice(0, 4000),
        result: String(result || "").slice(0, 40000),
        model: model || "",
        costRub: typeof costRub === "number" ? costRub : 0,
        cached,
      },
    });
  } catch (err) {
    console.error("[agent] сохранить задачу в историю не удалось:", err.message);
  }
}

// Список своих задач агента (для личного кабинета). Только свои записи.
async function listTasks(req, res) {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const tasks = await prisma.agentTask.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      instruction: true,
      result: true,
      model: true,
      costRub: true,
      cached: true,
      createdAt: true,
      projectId: true,
      project: { select: { name: true } },
    },
  });
  res.json({
    ok: true,
    tasks: tasks.map((t) => ({
      ...t,
      costRub: Number(t.costRub),
      project: t.project?.name || null,
    })),
  });
}

// Задача агента по id — для кнопки «Повторить» (возвращаем инструкцию, фронт
// подставляет её в чат; деньги спишутся только при реальной отправке).
async function getTask(req, res) {
  const task = await prisma.agentTask.findFirst({
    where: { id: req.params.id, userId: req.user.id },
    select: { id: true, instruction: true, projectId: true },
  });
  if (!task) return res.status(404).json({ error: "задача не найдена" });
  res.json({ ok: true, task });
}

// Запуск агента. req.user может быть null (гость в демо-режиме — см.
// middleware/chatQuota.js): демо/бесплатные уровни принудительно используют
// FREE_TIER_MODEL (0 ₽), поэтому userId=null просто не на что списывать.
async function run(req, res) {
  try {
    const { projectId, instruction, diffText, attachments, history, settings } = req.body;
    const userId = req.user?.id || null;
    const messages = await buildMessages({ instruction, diffText, attachments, userId, projectId, history, settings });
    // Model Router: выбираем модель по типу задачи, тарифу, доступности
    const forceModelRaw = await resolveModel(req);
    const temperature = await resolveTemperature(req);
    const userTier = req.chatTier || (req.user ? "free" : "guest");
    const availableModels = await llm.getModelsStatus().catch(() => null);
    const modelPick = pickModelByTask({
      taskType: "agent",
      userTier,
      forceModel: forceModelRaw,
      availableModels,
    });
    const forceModel = modelPick.model;

    // Бюджет и трейс задачи (Этап 3, agent-оркестрация)
    const budget = new AgentBudget();
    const trace = new AgentTrace({ userId, projectId, instruction, model: forceModel || "default" });
    trace.event("start", { instruction: instruction?.slice(0, 100), model: forceModel, reason: modelPick.reason });

    // 0) Проверка доступности отключена: позволяем gateway самому сделать fallback на mock
    // const modelCheck = await checkModelAvailable(forceModel);

    // 1) Кэш: одинаковый запрос не оплачиваем повторно.
    const cacheKey = cache.key("agent", messages);
    const cached = await cache.get(cacheKey);
    if (cached) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId });
      recordEvent(req, res, "agent_task", { cached: true });
      return res.json({ ...cached, cached: true });
    }

    // 2) Живой вызов модели с поддержкой Function Calling (Tools)
    const projectDir = await resolveOwnedRepoDir(projectId, userId);
    if (projectDir) await gitUtils.ensureGitRepo(projectDir).catch(console.error);
    let currentMessages = [...messages];
    let result = null;
    let totalCost = 0;

    for (let i = 0; i < 3; i++) {
      result = await llm.complete({
        taskType: "agent",
        messages: currentMessages,
        userId,
        projectId,
        forceModel,
        temperature,
      });
      totalCost += result.costRub || 0;

      // Бюджет: считаем шаг, проверяем лимиты
      const stepCheck = budget.addStep({
        promptTokens: result.promptTokens || 0,
        outputTokens: result.outputTokens || 0,
        costRub: result.costRub || 0,
      });
      trace.llmCall({
        model: result.model,
        promptTokens: result.promptTokens,
        outputTokens: result.outputTokens,
        costRub: result.costRub,
      });
      if (!stepCheck.ok) {
        trace.error("budget_exceeded: " + stepCheck.reason);
        console.warn(`[agent] Budget exceeded: ${stepCheck.reason}`, stepCheck);
        break;
      }

      let toolCall = null;
      try {
        const cleaned = result.text.trim().replace(/^```(json)?\n?/, '').replace(/\n?```$/, '');
        const parsed = JSON.parse(cleaned);
        if (parsed.tool && parsed.args) toolCall = parsed;
      } catch (e) {}

      if (toolCall && projectDir) {
        console.log(`[agent] Tool call: ${toolCall.tool}`, toolCall.args);
        const toolResult = await runTool(toolCall.tool, toolCall.args, { projectDir, projectId, userId });
        
        let extraFeedback = "";
        // СТРОГИЙ ЦИКЛ: Если изменили файл — принудительно проверяем
        if (toolCall.tool === "write_file" || toolCall.tool === "edit_file") {
          // Двойная проверка: test_site (JS-синтаксис) + verify_code (ESLint+html-validate)
          const testRes = await runTool("test_site", { html_file: "index.html" }, projectDir);
          const verifyRes = await runTool("verify_code", {}, projectDir);
          
          if (!testRes.ok || !verifyRes.ok) {
            const errs = [
              ...(testRes.errors || (testRes.error ? [testRes.error] : [])),
              ...(verifyRes.errors || []).map(e => `${e.file}:${e.line} [${e.rule}] ${e.message}`),
            ].filter(Boolean).slice(0, 5);
            extraFeedback = `\n\n[СИСТЕМА] ⚠️ ВНИМАНИЕ! Найдены ошибки (test_site + verify_code):\n- ${errs.join("\n- ")}\nТы ОБЯЗАН исправить их.`;
          } else {
            extraFeedback = `\n\n[СИСТЕМА] ✅ Код прошёл проверки (test_site + ESLint + html-validate).`;
          }
        }

        currentMessages.push({ role: "assistant", content: result.text });
        currentMessages.push({ role: "user", content: `Результат инструмента ${toolCall.tool}:\n${JSON.stringify(toolResult, null, 2)}${extraFeedback}` });
        
        // Если тесты упали, увеличиваем лимит попыток (дадим шанс исправить)
        if (extraFeedback.includes("⚠️")) {
          if (i > 0) i--; // Откатываем счетчик, чтобы не прервать цикл
        }
        continue;
      }
      break; // Если это не tool call, то это финальный ответ
    }

    if (!result) {
      return res.status(500).json({ error: "Агент не смог завершить задачу." });
    }
    result.costRub = totalCost;

    // Автокоммит: если агент правил файлы, сохраняем изменения в Git
    if (projectDir && result.text) {
      await gitUtils.commitChanges(projectDir, "Agent: " + instruction.slice(0, 50)).catch(console.error);
    }

    // 3) Кладём в кэш на сутки + сохраняем в историю задач (для кабинета).
    await cache.set(cacheKey, result);
    await saveAgentTask({
      userId,
      projectId,
      instruction,
      result: result.text,
      model: result.model,
      costRub: result.costRub,
    });
    recordEvent(req, res, "agent_task", { cached: false });
    trace.event("done", { steps: budget.steps, costRub: budget.costRub });
    res.json({
      ...result,
      cached: false,
      budget: budget.report(),
      trace: trace.toJSON(),
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
}

// Потоковый запуск — та же логика, что в run(), но ответ модели льётся на
// фронтенд по мере генерации (SSE), а не единым JSON после полного ответа.
// Кэш-хиты по-прежнему отдаём одним куском — нет смысла "стримить" то, что
// уже есть целиком и бесплатно.
async function runStream(req, res) {
  const { projectId, instruction, diffText, attachments, history, settings } = req.body;
  const userId = req.user?.id || null;

  // Сначала проверяем доступность модели ДО открытия SSE — чтобы клиент
  // получил обычный JSON 400, а не обрывок стрима.
  let forceModel;
  let temperature;
  // Бюджет и трейс (Этап 3)
  const budget = new AgentBudget();
  const trace = new AgentTrace({ userId, projectId, instruction, model: "pending" });
  try {
    const forceModelRaw = await resolveModel(req);
    temperature = await resolveTemperature(req);
    const userTier = req.chatTier || (req.user ? "free" : "guest");
    const availableModels = await llm.getModelsStatus().catch(() => null);
    const modelPick = pickModelByTask({
      taskType: "agent",
      userTier,
      forceModel: forceModelRaw,
      availableModels,
    });
    forceModel = modelPick.model;
    trace.meta.model = forceModel;
    trace.event("start", { instruction: instruction?.slice(0, 100), model: forceModel, reason: modelPick.reason });
    // Проверка отключена для runStream
  } catch (err) {
    console.error("[agent] runStream pre-check error:", err);
    return res.status(500).json({ error: "внутренняя ошибка сервера" });
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  try {
    const messages = await buildMessages({ instruction, diffText, attachments, userId, projectId, history, settings });

    const cacheKey = cache.key("agent", messages);
    const cached = await cache.get(cacheKey);
    if (cached) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId });
      send({ type: "delta", delta: cached.text });
      send({ type: "done", ...cached, cached: true });
      return res.end();
    }

    const projectDir = await resolveOwnedRepoDir(projectId, userId);
    if (projectDir) await gitUtils.ensureGitRepo(projectDir).catch(console.error);
    let currentMessages = [...messages];
    let fullText = "";
    let totalCost = 0;
    let finalDoneEvent = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      let iterationText = "";
      let buffer = "";
      let isJson = null; // null = unknown, true = buffering, false = streaming
      let doneEvent = null;

      for await (const event of llm.completeStream({
        taskType: "agent",
        messages: currentMessages,
        userId,
        projectId,
        forceModel,
        temperature,
      })) {
        if (event.type === "delta") {
          iterationText += event.delta;
          if (isJson === null) {
            buffer += event.delta;
            const trimmed = buffer.trim();
            if (trimmed.length > 0) {
              if (trimmed.startsWith("{")) {
                isJson = true; // Potential tool call, buffer it silently
              } else {
                isJson = false;
                send({ type: "delta", delta: buffer });
                buffer = "";
              }
            }
          } else if (isJson === false) {
            send({ type: "delta", delta: event.delta });
          }
        } else if (event.type === "done") {
          doneEvent = event;
          totalCost += event.costRub || 0;
          // Бюджет на этот шаг модели
          const stepCheck = budget.addStep({
            promptTokens: event.promptTokens || 0,
            outputTokens: event.outputTokens || 0,
            costRub: event.costRub || 0,
          });
          trace.llmCall({
            model: event.model,
            promptTokens: event.promptTokens,
            outputTokens: event.outputTokens,
            costRub: event.costRub,
          });
          if (!stepCheck.ok) {
            trace.error("budget_exceeded: " + stepCheck.reason);
            send({ type: "error", error: "Превышен бюджет задачи: " + stepCheck.reason });
            return res.end();
          }
        } else if (event.type === "error") {
          send(event);
          return res.end();
        }
      }

      // Check for tool call if we buffered JSON
      let toolCall = null;
      if (isJson) {
        try {
          const cleaned = iterationText.trim().replace(/^```(json)?\n?/, '').replace(/\n?```$/, '');
          const parsed = JSON.parse(cleaned);
          if (parsed.tool && parsed.args) toolCall = parsed;
        } catch (e) {}
      }

      if (toolCall && projectDir) {
        send({ type: "tool_call", tool: toolCall.tool, args: toolCall.args });
        const toolStart = Date.now();
        const toolResult = await runTool(toolCall.tool, toolCall.args, { projectDir, projectId, userId });
        trace.toolCall(toolCall.tool, toolCall.args, toolResult, Date.now() - toolStart);
        
        let extraFeedback = "";
        // СТРОГИЙ ЦИКЛ: Если изменили файл — принудительно проверяем
        if (toolCall.tool === "write_file" || toolCall.tool === "edit_file") {
          send({ type: "tool_call", tool: "verify_code", args: {} });
          const testRes = await runTool("test_site", { html_file: "index.html" }, projectDir);
          const verifyRes = await runTool("verify_code", {}, projectDir);
          
          if (!testRes.ok || !verifyRes.ok) {
            const errs = [
              ...(testRes.errors || (testRes.error ? [testRes.error] : [])),
              ...(verifyRes.errors || []).map(e => `${e.file}:${e.line} [${e.rule}] ${e.message}`),
            ].filter(Boolean).slice(0, 5);
            extraFeedback = `\n\n[СИСТЕМА] ⚠️ Найдены ошибки (test_site + verify_code):\n- ${errs.join("\n- ")}\nТы ОБЯЗАН исправить их.`;
          } else {
            extraFeedback = `\n\n[СИСТЕМА] ✅ Код прошёл проверки (test_site + ESLint + html-validate).`;
          }
        }

        currentMessages.push({ role: "assistant", content: iterationText });
        currentMessages.push({ role: "user", content: `Результат инструмента ${toolCall.tool}:\n${JSON.stringify(toolResult, null, 2)}${extraFeedback}` });
        
        // Увеличиваем попытки при ошибке, чтобы дать шанс исправить
        if (extraFeedback.includes("⚠️")) {
          attempt--; 
        }
        continue;
      }

      // If not a tool call, it's the final answer
      if (isJson) {
        // It was buffered because it started with '{', but wasn't a tool call.
        // Flush the buffer as normal text.
        send({ type: "delta", delta: iterationText });
      }
      fullText = iterationText;
      finalDoneEvent = doneEvent;
      break;
    }

    if (finalDoneEvent) {
      finalDoneEvent.costRub = totalCost;
      
      // Автокоммит после успешного завершения стрима
      if (projectDir && fullText) {
        await gitUtils.commitChanges(projectDir, "Agent: " + instruction.slice(0, 50)).catch(console.error);
      }
      
      trace.event("done", { steps: budget.steps, costRub: budget.costRub });
      send({
        type: "done",
        ...finalDoneEvent,
        budget: budget.report(),
        trace: trace.toJSON(),
      });
      await cache.set(cacheKey, {
        text: fullText,
        model: finalDoneEvent.model,
        promptTokens: finalDoneEvent.promptTokens,
        outputTokens: finalDoneEvent.outputTokens,
        costRub: finalDoneEvent.costRub,
      });
      await saveAgentTask({
        userId,
        projectId,
        instruction,
        result: fullText,
        model: finalDoneEvent.model,
        costRub: finalDoneEvent.costRub,
      });
    }
  } catch (err) {
    console.error("[agent] runStream error:", err);
    const msg = (err.name === 'TimeoutError' || (err.message && err.message.includes('timeout')))
      ? 'Сервис ИИ не ответил вовремя. Попробуйте позже.'
      : 'Не удалось получить ответ от ИИ. Попробуйте позже.';
    send({ type: "error", error: msg });
  } finally {
    res.end();
  }
}

// Шаблоны типовых задач для стартовых кнопок чата. Храним в JSON-файле на
// сервере, чтобы менять кнопки без пересборки фронта. Эндпоинт публичный —
// кнопки видны и гостю в демо-режиме, секретов здесь нет.
function listTemplates(req, res) {
  try {
    const raw = fs.readFileSync(path.join(__dirname, "..", "taskTemplates.json"), "utf8");
    res.setHeader("Cache-Control", "public, max-age=300"); // 5 мин — кнопки не «плавают» при каждом заходе
    res.json({ ok: true, ...JSON.parse(raw) });
  } catch (err) {
    res.status(500).json({ error: "шаблоны недоступны: " + err.message });
  }
}


// Сжатие контекста: превращает длинную историю диалога в резюме + факты.
async function compress(req, res) {
  try {
    const { history, projectId } = req.body;
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "нужен вход" });
    if (!history || !Array.isArray(history) || history.length === 0) {
      return res.status(400).json({ error: "пустая история" });
    }

    const messages = [
      { role: "system", content: "Ты — аналитик диалогов. Проанализируй историю и верни строго JSON: {\"summary\": \"краткое резюме в 3-5 предложениях\", \"facts\": [\"факт о проекте\", ...]}. В facts выделяй только долговременные предпочтения и решения (дизайн, правила, ограничения). Не включай приветствия и воду." },
      { role: "user", content: history.map(m => `${m.role}: ${m.content}`).join("\n\n") }
    ];

    // Проверяем, существует ли пользователь (чтобы не ловить FK на token_logs)
    let validUserId = null;
    if (userId) {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (u) validUserId = userId;
    }

    const result = await llm.complete({
      taskType: "agent",
      messages,
      userId: validUserId, // null, если юзер не найден (сжатие без списания)
      forceModel: "deepseek-chat",
    });

    let parsed = null;
    try {
      // Попытка 1: прямой парсинг после очистки markdown
      const cleaned = result.text.replace(/^```(json)?\n?/, "").replace(/\n?```$/, "").trim();
      parsed = JSON.parse(cleaned);
    } catch (e1) {
      try {
        // Попытка 2: вырезаем от первой { до последней }
        const firstBrace = result.text.indexOf("{");
        const lastBrace = result.text.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
          const jsonStr = result.text.substring(firstBrace, lastBrace + 1);
          parsed = JSON.parse(jsonStr);
        }
      } catch (e2) {
        // Попытка 3 не удалась
      }
    }

    // Если после всех попыток JSON так и не распарсился — делаем fallback
    if (!parsed) {
      console.warn("[agent] compress: LLM вернул не-JSON. Используем сырой текст.");
      parsed = { summary: (result.text || "").slice(0, 1000), facts: [] };
    }

    // Сохраняем резюме в сессию
    const session = await prisma.agentChatSession.create({
      data: {
        userId,
        projectId: projectId || null,
        summary: parsed.summary || "",
        messageCount: history.length,
        status: "archived",
      },
    });

    // Сохраняем факты в память проекта (если projectId есть)
    if (projectId && Array.isArray(parsed.facts)) {
      for (const fact of parsed.facts) {
        await prisma.projectMemory.create({
          data: { projectId, content: String(fact).slice(0, 500), category: "fact" },
        });
      }
    }

    res.json({ ok: true, sessionId: session.id, summary: parsed.summary, facts: parsed.facts || [] });
  } catch (err) {
    console.error("[agent] compress error:", err);
    res.status(500).json({ error: "ошибка сжатия" });
  }
}


// Удаление задачи из истории (только своей)
async function deleteTask(req, res) {
  if (!req.user) return res.status(401).json({ error: "нужен вход" });
  const id = req.params.id;
  try {
    const task = await prisma.agentTask.findFirst({ where: { id, userId: req.user.id } });
    if (!task) return res.status(404).json({ error: "задача не найдена" });
    await prisma.agentTask.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    console.error("[agent] deleteTask error:", err);
    res.status(500).json({ error: "ошибка удаления" });
  }
}

module.exports = { deleteTask, quote, run, runStream, runSchema, buildMessages, listTasks, getTask, saveAgentTask, listTemplates, compress };
