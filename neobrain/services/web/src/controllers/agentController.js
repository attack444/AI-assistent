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
const { attachmentsToParts, hasImages } = require("../utils/visionParts");
const { runTool } = require("../agentTools");
const { buildRepoMap } = require("../agentRepoMap");
const mcp = require("../mcpClient");
const gitUtils = require("../utils/git");
const { AgentBudget } = require("../agentBudget");
const { AgentTrace } = require("../agentTrace");
const { pickModel: pickModelByTask } = require("../agentModelRouter");
const workspaceAccess = require("../utils/workspaceAccess");
const { runAgentLoop } = require("../agentOrchestrator");
const { snapshotProject, evaluateFileChanges } = require("../agentChanges");
const { forceModelForTier } = require("../middleware/chatQuota");
const { recordEvent } = require("../utils/analytics");
const llmSettings = require("../llmSettings");
const agentSettingsC = require("./agentSettingsController");
const agentRoles = require("../agentRoles");
const { getRolePack, rolePromptSuffix } = require("../agentRolePacks");
const billingLedger = require("../billingLedger");
const { releaseReservation, refundFreeAttempt } = require("../agentBilling");
const terminalBus = require("../terminalBus");

// Вложение файла из "скрепки" в чате: текстовые файлы (код/конфиги) или
// картинки (kind:"image" + data-URL) — последние идут в vision-модель
// (deepseek-flash) как content-части, см. utils/visionParts.js.
const attachmentSchema = z.object({
  name: z.string().min(1).max(200),
  content: z.string().max(1_800_000), // ~1.2 МБ картинка в base64 или 50 КБ текста
  kind: z.enum(["text", "image"]).optional(),
});

const runSchema = z.object({
  projectId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
  mode: z.enum(["build", "plan"]).optional(),
  // Роль при повторном запуске: без неё нельзя сменить специализацию задачи,
  // созданной из чата (agent_role есть только в createTaskSchema).
  agent_role: z.string().max(40).optional().nullable(),
  // Идемпотентность для 202-запуска без готового taskId.
  clientRequestId: z.string().uuid().optional().nullable(),
  instruction: z.string().min(3, "опиши задачу").max(4000),
  // Для diff-режима: либо projectId СВОЕГО проекта (diff соберём на сервере),
  // либо готовый diff-текст, либо вложенные файлы. Произвольный путь к
  // каталогу на сервере от клиента НЕ принимаем — это позволило бы читать
  // git diff любого репозитория на диске.
  diffText: z.string().max(200_000).optional(),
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
      model: z.enum(["deepseek-chat", "deepinfra-deepseek-v3", "deepinfra-llama-33-70b", "claude-3-5-sonnet", "mock"]).optional(),
      temperature: z.number().min(0).max(2).optional(),
      tone: z.enum(["assistant", "engineer"]).optional(),
      dialogue: z.boolean().optional(),
    })
    .optional(),
});

const createTaskSchema = z.object({
  instruction: z.string().trim().min(3, "опиши задачу").max(4000),
  model: z.string().max(80).optional().nullable(),
  mode: z.enum(["build", "plan"]).default("build"),
  agent_role: z.string().max(40).optional().nullable(),
  // Ключ идемпотентности: повторная отправка того же запроса (retry после
  // таймаута/двойной клик) возвращает существующую задачу.
  clientRequestId: z.string().uuid().optional().nullable(),
  // Имя из UI «Контекст проекта»; внутри храним как projectId.
  project_context: z.string().uuid().optional().nullable(),
  // Вложения: текстовые файлы и картинки (kind:"image", data-URL) для vision.
  attachments: z.array(attachmentSchema).max(5).optional(),
});


// projectId → каталог репозитория на диске (см. SITES_ROOT в services/worker).
// Только для СВОИХ проектов — иначе один клиент мог бы читать diff чужого
// проекта, просто угадав/подсмотрев чужой projectId.
async function resolveOwnedRepoDir(projectId, userId) {
  if (!projectId || !userId) return null;
  const project = await workspaceAccess.roleForProject(projectId, userId);
  if (!project || !workspaceAccess.atLeast(project.role, "viewer")) return null;
  const dir = path.join(config.sitesRoot, projectId);
  // Важно: локальные/ZIP-проекты могут быть без .git — агент всё равно
  // должен видеть файлы. Git инициализируется перед работой в run/runStream.
  const exists = await fs.promises.access(dir).then(() => true).catch(() => false);
  return exists ? dir : null;
}

// Размер снимка проекта для сметы. Без него большие проекты получали hold
// только за текст инструкции, а worker упирался в budget_exceeded.
// Кэш 60 секунд: quote вызывается на каждый ввод, а чтение 70 КБ файлов
// на каждую букву — лишняя нагрузка.
const contextSizeCache = new Map();
const CONTEXT_SIZE_TTL_MS = 60_000;
async function projectContextChars(projectId, userId) {
  if (!projectId || !userId) return 0;
  const key = `${userId}:${projectId}`;
  const hit = contextSizeCache.get(key);
  if (hit && Date.now() - hit.at < CONTEXT_SIZE_TTL_MS) return hit.chars;
  const dir = await resolveOwnedRepoDir(projectId, userId);
  let chars = 0;
  if (dir) {
    const ctx = await buildRepoMap(dir, "").catch(() => "");
    chars = ctx ? ctx.length : 0;
  }
  contextSizeCache.set(key, { at: Date.now(), chars });
  return chars;
}

function attachmentsToPrompt(attachments) {
  // Только текстовые вложения идут в текст; картинки (kind:"image") — в
  // content-части (см. buildMessages/visionParts).
  const texts = (attachments || []).filter((a) => a && a.kind !== "image" && typeof a.content === "string");
  if (!texts.length) return "";
  return (
    "\n\nПриложенные файлы (для контекста):\n" +
    texts.map((a) => `### Файл: ${a.name}\n\`\`\`\n${a.content}\n\`\`\``).join("\n\n")
  );
}

// Модель иногда возвращает tool call как «финальный текст» (без выполнения).
// Такой ответ нельзя кэшировать: иначе он навсегда останется вместо результата.
function isToolCallText(text) {
  try {
    const t = String(text || "").trim().replace(/^```(json)?\n?/, "").replace(/\n?```$/, "");
    const p = JSON.parse(t);
    return !!(p && p.tool && p.args);
  } catch (e) { return false; }
}

// Системный промпт — понятный, человеческий. Отвечай обычным текстом/markdown;
// diff — ТОЛЬКО когда задача про правку кода, и в блоке ```diff. Раньше промпт
// требовал отвечать патчем всегда, из-за чего даже «привет» превращался в
// бессвязный псевдо-diff (см. замер: guest-ответ модели на приветствие).
function systemPromptFor(tone, hasCodeContext, mcpTools = []) {
  const base =
    tone === "engineer"
      ? "Ты — лаконичный senior-инженер в чате NeoBrain. Отвечай по делу, без воды, на языке пользователя."
      : "Ты — дружелюбный и аккуратный ИИ-ассистент NeoBrain. Отвечай понятно, как живой собеседник, на языке пользователя.";
  // 2026-10-31: продукт больше не «про сайты». Проект — рабочая папка, в ней
  // могут быть любые файлы и задачи (код, скрипты, данные, документы).
  // Главное правило: задача, требующая изменений, ДОЛЖНА закончиться вызовом
  // инструментов и правкой файлов. Ответ «вот как это сделать» без изменений
  // считается провалом задачи — именно из-за этого агент раньше описывал, но
  // не создавал файлы.
  const codeRules =
    "Проект пользователя — это рабочая папка с файлами, а не только сайт. " +
    "В ней могут быть любые задачи: код на любом языке, скрипты, данные (csv/json), документы (md), конфиги, вёрстка. " +
    "Не считай, что задача обязательно про сайт, и не ограничивай себя HTML. " +
    "ЕСЛИ ЗАДАЧА ТРЕБУЕТ ИЗМЕНЕНИЙ — ты обязан выполнить её инструментами (write_file/edit_file и т.п.) и изменить файлы проекта. " +
    "Ответ с описанием или инструкцией вместо реальных изменений считается невыполненной задачей. " +
    "Если задача — только вопрос или объяснение, отвечай текстом без изменения файлов. " +
    // 2026-10-31: замер приёмки показал, что модель тратит 20–40 ₽ на простую
    // задачу, если «исследует» проект: читает все файлы, запускает тесты,
    // переписывает README. Эти правила задают границы разумной работы.
    "В системном сообщении уже есть СНИМОК ПРОЕКТА: дерево файлов и содержимое ключевых файлов. " +
    "Не вызывай list_files/read_file только чтобы узнать структуру — она уже перед тобой; читай файл, лишь если его нет в снимке или нужно полное содержимое. " +
    "Делай минимально достаточное изменение: не добавляй функции, тесты, документацию и рефакторинг, о которых не просили. " +
    "Когда задача выполнена — сразу верни короткий итог и больше не вызывай инструменты; не запускай тесты и команды проекта, если об этом не просили. " +
    // run_command выполняется в worker-песочнице; аварийный выключатель.
    (process.env.DISABLE_RUN_COMMAND === "1"
      ? "Инструмент run_command отключён администратором — не вызывай его. "
      : "") +
    "После правок можешь показать короткий итог и, при необходимости, diff отдельным блоком в ```diff. " +
    "Язык ответа — язык пользователя.";

  
  let mcpRules = "";
  if (mcpTools && mcpTools.length > 0) {
    mcpRules = "\n\nДоступные MCP-инструменты (внешние серверы):\n" +
      mcpTools.map(t => `- ${'${t.name}'}: ${'${t.description}'} (вызов: {"tool": "mcp__${t.server}__${t.name}", "args": {...}})`).join("\n");
  }

  const toolRules = hasCodeContext
    ? "\n\nУ тебя есть инструменты для работы с файлами проекта: list_files, read_file, write_file, edit_file, search_files, run_command, create_plan. " +
      "Вызывай их штатным механизмом вызова инструментов (function calling) — не описывай действие текстом вместо вызова. " +
      "Задача считается выполненной только после того, как файлы проекта реально изменены.\n" +
      "Если инструменты в этой модели недоступны — верни СТРОГО JSON без markdown-оберток:\n" +
      '{"tool": "search_files", "args": {"query": "текст для поиска"}}\n' +
      '{"tool": "read_file", "args": {"path": "путь/к/файлу"}}\n' +
      '{"tool": "list_files", "args": {"path": "."}}\n' +
      '{"tool": "edit_file", "args": {"path": "путь/к/файлу", "old_string": "старый код", "new_string": "новый код"}}\n' +
      '{"tool": "write_file", "args": {"path": "путь/к/файлу", "content": "полный новый код"}}\n' +
      '{"tool": "create_plan", "args": {"steps": ["шаг 1", "шаг 2", "шаг 3"]}}\n' +
      '{"tool": "test_site", "args": {"html_file": "index.html"}}\n' +
      '{"tool": "web_search", "args": {"query": "текст запроса"}}\n' +
      '{"tool": "remember", "args": {"content": "факт о проекте", "category": "fact"}}\n' +
      '{"tool": "run_command", "args": {"command": "npm", "args": ["install", "express"], "cwd": "."}}\n' +
      '{"tool": "site_care", "args": {}}\n' +
      '{"tool": "fetch_url", "args": {"url": "https://..."}}\n' +
      '{"tool": "project_status", "args": {}}\n' +
      '{"tool": "visual_check", "args": {}}\n' +
      '{"tool": "list_versions", "args": {}}\n' +
      '{"tool": "undo_last_change", "args": {}}\n' +
      "site_care: SEO-оценка и ошибки проекта. Используй для проверки перед правками.\n" +
      "fetch_url: читает публичную страницу/документацию. project_status: состояние проекта. visual_check: скриншоты и проверка переполнения/битых картинок. list_versions/undo_last_change: история и откат. Публикация и деплой больше не поддерживаются — проект забирают ZIP или Git bundle.\n" +
      'run_command: одна команда за вызов (без &&, ;, |, $()). Разрешены: npm, npx, node, yarn, pnpm, python, python3, pip, pip3, git, ls, cat, grep, find, head, tail, wc, mkdir, touch, rm, cp, mv, echo, pwd, date, which. Аргументы не могут быть абсолютными путями или содержать .. . Если нужно две команды — вызови run_command дважды.\n' +
      "ВАЖНО: Если клиент сообщает важную информацию о проекте (дизайн, предпочтения, ограничения), сохрани это через remember.\n" +
      "ВАЖНО: Если задача сложная (больше 2 шагов), сначала вызови create_plan, чтобы показать план. После изменения HTML/JS обязательно вызови test_site, чтобы проверить, что страница работает без ошибок. Если тест упал — исправь ошибки и вызови test_site снова. Если нужна актуальная информация, документация или примеры кода — используй web_search.\n" +
      "После вызова инструмента ты получишь результат. Когда задача будет выполнена, верни обычный текстовый ответ."
    : "";

  const generalTools = hasCodeContext
    ? ""
    : "\n\nДоступны инструменты без проекта: " +
      '{"tool": "web_search", "args": {"query": "..."}}\n' +
      '{"tool": "fetch_url", "args": {"url": "https://..."}}\n' +
      "Верни СТРОГО JSON без markdown, если нужен инструмент.\n";
  return `${base} ${codeRules}${toolRules}${generalTools}${mcpRules}` + (hasCodeContext ? " Пользователь прислал изменения кода (diff) — учти их в ответе." : "");
}

// Построить сообщения для модели: system + история диалога + новый запрос
// (с diff/вложениями). Возвращает массив сообщений для gateway.
async function buildMessages({ instruction, diffText, attachments, userId, projectId, history, settings, agentRole }) {
  const ownedRepoDir = await resolveOwnedRepoDir(projectId, userId);
  // Repo map вместо 70 КБ «снимка»: дерево + символы + 2 самых релевантных
  // файла. Остальное модель дочитывает через read_file/search_files.
  const projectContext = ownedRepoDir ? await buildRepoMap(ownedRepoDir, instruction).catch(() => "") : "";
  let userContent;
  if (ownedRepoDir) {
    let diff = { base: "HEAD", files: [], fileCount: 0 };
    try { diff = await collectDiff(ownedRepoDir); } catch (e) { /* ещё не git-репозиторий */ }
    userContent = diff.files && diff.files.length ? diffToPrompt(diff, instruction) : `Задача: ${instruction}`;
  } else if (diffText) {
    userContent = diffToPrompt({ files: [{ file: "changes", status: "M", patch: diffText }] }, instruction);
  } else {
    userContent = `Задача: ${instruction}`;
  }
  userContent += attachmentsToPrompt(attachments);

  // Картинки не вставляем в текст — они идут отдельными content-частями
  // в user-сообщение (vision-модель deepseek-flash, см. utils/visionParts.js).
  const { images } = attachmentsToParts(attachments);

  // Загружаем долговременную память проекта
  let projectMemoryPrompt = "";
  if (projectId && userId) {
    const accessRole = await workspaceAccess.roleForProject(projectId, userId).catch(() => null);
    if (!accessRole || !workspaceAccess.atLeast(accessRole.role, "viewer")) {
      projectId = null;
    }
  }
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
  const rolePack = getRolePack(agentRole);
  const system = (internal.systemPromptOverride || systemPromptFor(tone, hasCodeContext, mcpTools)) +
    rolePromptSuffix(rolePack) +
    (projectContext ? "\n\nREPO MAP (дерево + релевантные файлы):\n" + projectContext : "") +
    projectMemoryPrompt;

  const messages = [{ role: "system", content: system }];

  // История диалога: учитываем и внутреннюю настройку, и персональную.
  const dialogue = typeof settings?.dialogue === "boolean" ? settings.dialogue : internal.dialogueEnabled;
  if (dialogue && internal.maxHistoryMessages > 0 && Array.isArray(history) && history.length) {
    messages.push(...history.slice(-internal.maxHistoryMessages));
  }
  messages.push({ role: "user", content: images.length ? [{ type: "text", text: userContent }, ...images] : userContent });
  return messages;
}

// Какая модель ответит: гость/бесплатный → FREE_TIER_MODEL (настройка),
// платный → выбор пользователя из профиля или внутренняя по умолчанию.
async function getBalanceRub(userId) {
  if (!userId) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { balanceRub: true } }).catch(() => null);
  return u ? Number(u.balanceRub || 0) : 0;
}

function budgetFor(balance, free = false) {
  return new AgentBudget({
    maxSteps: free ? 20 : 10000,
    maxDurationMs: 24 * 60 * 60 * 1000,
    maxCostRub: free ? 5 : (balance == null ? 1e9 : Math.max(0, balance)),
  });
}

// Hold/reserve: атомарно замораживаем сумму только если она реально свободна.
async function reserveBalance(userId, amount, taskId = null) {
  const value = Math.max(0, Number(amount) || 0);
  if (!userId || value <= 0) return false;
  try {
    const rows = await prisma.$queryRaw`
      UPDATE "users"
      SET "reservedRub" = "reservedRub" + ${value}
      WHERE "id" = ${userId}
        AND ("balanceRub" - "reservedRub") >= ${value}
      RETURNING "id"
    `;
    if (Array.isArray(rows) && rows.length > 0) {
      await billingLedger.recordHold({ userId, taskId, amountRub: value, meta: { source: "agent_task" } });
      return true;
    }
    return false;
  } catch (e) {
    console.error("[agent] reserve:", e.message);
    return false;
  }
}

async function claimFreeAttempt(userId) {
  if (!userId) return false;
  const r = await prisma.user.updateMany({
    where: { id: userId, freeAttemptsLeft: { gt: 0 } },
    data: { freeAttemptsLeft: { decrement: 1 } },
  }).catch(() => ({ count: 0 }));
  return r.count > 0;
}

// Возвращает { ok, holdRub, freeAttempt, status, error }.
async function prepareFunding(userId, requestedHold = null, taskId = null) {
  if (!userId) return { ok: true, holdRub: 0, freeAttempt: true };
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { balanceRub: true, reservedRub: true, freeAttemptsLeft: true },
  }).catch(() => null);
  if (!u) return { ok: false, status: 402, error: "аккаунт не найден" };
  const balance = Number(u.balanceRub || 0);
  const reserved = Number(u.reservedRub || 0);
  const freeLeft = Number(u.freeAttemptsLeft || 0);

  if (balance <= 0) {
    if (freeLeft <= 0) {
      return { ok: false, status: 402, error: "Недостаточно баланса. Бесплатные попытки исчерпаны." };
    }
    const claimed = await claimFreeAttempt(userId);
    if (!claimed) {
      return { ok: false, status: 409, error: "Бесплатная попытка уже использована. Попробуйте ещё раз." };
    }
    return { ok: true, holdRub: 0, freeAttempt: true };
  }

  const available = Math.round((balance - reserved) * 100) / 100;
  if (available <= 0) {
    return { ok: false, status: 409, error: "Средства уже зарезервированы другой задачей. Дождитесь её завершения." };
  }
  const requested = Number(requestedHold);
  // Если смета недоступна — консервативно держим весь свободный остаток.
  // Иначе — maxCostRub из quote, но не больше свободного баланса.
  const target = Number.isFinite(requested) && requested > 0
    ? Math.min(available, Math.max(0.01, Math.round(requested * 100) / 100))
    : available;
  const held = await reserveBalance(userId, target, taskId);
  if (!held) {
    return { ok: false, status: 409, error: "Не удалось зарезервировать средства. Обновите баланс и повторите." };
  }
  return { ok: true, holdRub: target, freeAttempt: false };
}

// Вход для сметы цены: картинки не пихаем в текст (data-URL раздул бы смету),
// вместо этого добавляем консервативный допуск ~1500 токенов на изображение
// (провайдер считает картинку токенами при vision-обработке).
function quoteInput({ instruction, diffText, attachments }) {
  const { images, texts } = attachmentsToParts(attachments);
  const attachmentsText = texts.map((a) => a.content || "").join("\n");
  const imagePad = images.length ? "\n" + "x".repeat(1500 * images.length) : "";
  return `${instruction || ""}\n${diffText || ""}\n${attachmentsText}${imagePad}`;
}

async function estimateHoldRub({ instruction, diffText, attachments, projectMode, forceModel, projectId, userId }) {
  try {
    const contextChars = await projectContextChars(projectId, userId);
    const contextPad = contextChars > 0 ? "\n" + "x".repeat(Math.min(contextChars, 70000)) : "";
    const q = await llm.quote({
      taskType: "agent",
      inputText: quoteInput({ instruction, diffText, attachments }) + contextPad,
      expectedOutputTokens: projectMode === "plan" ? 600 : 1800,
      forceModel,
    });
    const max = Number(q.maxCostRub || q.costRub);
    return Number.isFinite(max) && max > 0 ? max : null;
  } catch (e) {
    console.error("[agent] quote/hold:", e.message);
    return null;
  }
}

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
// Используем существующий pricing-движок gateway: он уже знает тарифы моделей,
// курс USD/RUB и наценку. Режим влияет на ожидаемый размер ответа.
async function quote(req, res) {
  const { instruction = "", diffText = "", attachments = [], model, mode } = req.body || {};
  const rawProjectId = req.body?.projectId;
  const projectId = typeof rawProjectId === "string" && z.string().uuid().safeParse(rawProjectId).success
    ? rawProjectId
    : null;
  const projectMode = mode === "plan" ? "plan" : "build";
  const forceModel = typeof model === "string" && model.trim() ? model.trim().slice(0, 80) : undefined;
  const contextChars = await projectContextChars(projectId, req.user?.id);
  const contextPad = contextChars > 0 ? "\n" + "x".repeat(Math.min(contextChars, 70000)) : "";
  const q = await llm.quote({
    taskType: "agent",
    inputText: quoteInput({ instruction, diffText, attachments }) + contextPad,
    expectedOutputTokens: projectMode === "plan" ? 600 : 1800,
    forceModel,
  });
  res.json({ ...q, mode: projectMode, estimated: true, contextChars });
}

// Сохранить выполненную задачу агента в историю («что я уже сделал» в кабинете).
// Пишем только для вошедших (userId != null) и только при живом вызове модели
// (кэш-хит не создаёт новую задачу — она уже сохранена при первом запуске).
// Ошибка записи не должна ронять сам запрос агента: это вспомогательное
// действие, а не часть основного биллинга.
async function saveAgentTask({ userId, projectId, instruction, result, model, costRub, cached = false, taskId = null, mode = "build", status = "completed" }) {
  if (!userId || !instruction) return null;
  try {
    const data = {
      projectId: projectId || null,
      taskType: "agent",
      instruction: String(instruction).slice(0, 4000),
      result: String(result || "").slice(0, 40000),
      model: model || "",
      costRub: typeof costRub === "number" ? costRub : 0,
      cached: !!cached,
      mode: mode === "plan" ? "plan" : "build",
      status,
    };
    if (taskId) {
      // Задача, созданная экраном «Новая задача», обновляется, а не дублируется.
      const owned = await prisma.agentTask.findFirst({ where: { id: taskId, userId }, select: { id: true } });
      if (owned) {
        return await prisma.agentTask.update({ where: { id: taskId }, data });
      }
    }
    return await prisma.agentTask.create({ data: { userId, ...data } });
  } catch (err) {
    console.error("[agent] сохранить задачу в историю не удалось:", err.message);
    return null;
  }
}

// Терминал IDE: храним только короткие шаги выполнения (не промпты и не
// секреты). Логи читаются опросом /api/agent/tasks/:id/terminal.
function traceTerminalLines(events) {
  const lines = [];
  for (const ev of Array.isArray(events) ? events : []) {
    if (ev.type === "plan") {
      const steps = Array.isArray(ev.steps) ? ev.steps.length : 0;
      lines.push(`[Plan] Составлен план${steps ? ` · шагов: ${steps}` : ""}`);
    } else if (ev.type === "llm_call") {
      const tok = (Number(ev.promptTokens) || 0) + (Number(ev.outputTokens) || 0);
      lines.push(`[LLM] ${ev.model || "модель"}${tok ? ` · ${tok} токенов` : ""}`);
    } else if (ev.type === "tool_call") {
      lines.push(`[Tool] ${ev.tool || "tool"} · ${ev.ok === false ? "ошибка" : "OK"}${ev.error ? `: ${String(ev.error).slice(0, 160)}` : ""}`);
    } else if (ev.type === "verify") {
      const errors = Array.isArray(ev.errors) ? ev.errors.filter(Boolean).slice(0, 3) : [];
      lines.push(`[Test] ${ev.ok ? "проверка пройдена" : "найдены замечания"}${errors.length ? `: ${errors.join("; ").slice(0, 240)}` : ""}`);
    } else if (ev.type === "error") {
      lines.push(`[Error] ${String(ev.message || "ошибка").slice(0, 240)}`);
    }
  }
  return lines;
}

async function appendTaskTerminal(taskId, userId, lines) {
  if (!taskId || !userId) return;
  const incoming = (Array.isArray(lines) ? lines : [lines]).filter(Boolean).map((text) => ({
    at: new Date().toISOString(),
    text: String(text).slice(0, 500),
  }));
  if (!incoming.length) return;
  try {
    const task = await prisma.agentTask.findFirst({ where: { id: taskId, userId }, select: { terminalLogs: true } });
    if (!task) return;
    const old = Array.isArray(task.terminalLogs) ? task.terminalLogs : [];
    const next = old.concat(incoming).slice(-250);
    const updated = await prisma.agentTask.update({
      where: { id: taskId },
      data: { terminalLogs: next },
      select: { status: true, costRub: true, result: true },
    });
    terminalBus.publishTask(taskId, {
      logs: next,
      status: updated.status,
      costRub: updated.costRub,
      result: updated.result,
    });
  } catch (err) {
    // Терминал не должен ронять выполнение задачи.
    console.error("[agent] terminal log:", err.message);
  }
}

// Создание черновика задачи из экрана «Новая задача». Сама задача ещё не
// выполняется: её запускает IDE/чат, передавая taskId в /api/agent/run.
async function createTask(req, res) {
  const { instruction, model, mode, project_context, agent_role, clientRequestId, attachments } = req.body;
  let projectId = project_context || null;
  let billingUserId = req.user.id;
  if (projectId) {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, workspaceId: true },
    });
    const accessRow = project ? await workspaceAccess.roleForProject(projectId, req.user.id) : null;
    if (!project || !accessRow) return res.status(404).json({ error: "проект не найден" });
    if (!workspaceAccess.atLeast(accessRow.role, "editor")) {
      return res.status(403).json({ error: "нет прав на запуск агента в этом проекте" });
    }
    if (project.workspaceId) {
      const ws = await prisma.workspace.findUnique({
        where: { id: project.workspaceId },
        select: { ownerId: true },
      });
      if (ws) billingUserId = ws.ownerId;
    }
  }

  // Идемпотентность: если клиент повторяет запрос с тем же ключом, отдаём уже
  // созданную задачу. Проверка ДО create, плюс обработка P2002 ниже — на
  // случай одновременных запросов.
  if (clientRequestId) {
    const existing = await prisma.agentTask.findFirst({
      where: { userId: req.user.id, clientRequestId },
    });
    if (existing) return res.status(200).json({ ok: true, task: existing, deduplicated: true });
  }

  const role = agentRoles.resolveSlug(String(agent_role || "developer"));
  try {
    const task = await prisma.agentTask.create({
      data: {
        userId: req.user.id,
        billingUserId,
        projectId,
        taskType: "agent",
        instruction: String(instruction).slice(0, 4000),
        result: "",
        model: String(model || "").slice(0, 80),
        mode: mode === "plan" ? "plan" : "build",
        status: "pending",
        costRub: 0,
        agentRole: role,
        clientRequestId: clientRequestId || null,
        attachments: Array.isArray(attachments) && attachments.length ? attachments : [],
        terminalLogs: [{ at: new Date().toISOString(), text: "[Queue] Задача создана и ожидает запуска" }],
      },
    });
    res.status(201).json({ ok: true, task });
  } catch (err) {
    // Уникальный индекс (userId, clientRequestId): параллельный дубль.
    if (err && err.code === "P2002" && clientRequestId) {
      const existing = await prisma.agentTask.findFirst({
        where: { userId: req.user.id, clientRequestId },
      });
      if (existing) return res.status(200).json({ ok: true, task: existing, deduplicated: true });
    }
    throw err;
  }
}

// =============================================================================
//  Durable-путь для legacy POST /api/agent/run (без taskId).
//
//  Раньше авторизованный пользователь получал синхронный ответ: web сам
//  выполнял runAgentLoop, Nginx мог оборвать запрос на 60 секундах, а
//  повторный клик — создать вторую задачу. Теперь создаём AgentTask с теми
//  же входными данными (diff/вложения/история/настройки) и запускаем через
//  startTask: 202 → outbox → agent_worker. Гости остаются на старом
//  синхронном демо-пути, потому что AgentTask требует userId.
// =============================================================================
async function createTaskFromRun(userId, body) {
  const projectId = body.projectId || null;
  let billingUserId = userId;
  if (projectId) {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, workspaceId: true },
    });
    if (!project) {
      const err = new Error("проект не найден");
      err.status = 404;
      throw err;
    }
    const accessRow = await workspaceAccess.roleForProject(projectId, userId);
    if (!accessRow || !workspaceAccess.atLeast(accessRow.role, "editor")) {
      const err = new Error("нет прав на запуск агента в этом проекте");
      err.status = 403;
      throw err;
    }
    if (project.workspaceId) {
      const ws = await prisma.workspace.findUnique({
        where: { id: project.workspaceId },
        select: { ownerId: true },
      });
      if (ws) billingUserId = ws.ownerId;
    }
  }

  if (body.clientRequestId) {
    const existing = await prisma.agentTask.findFirst({
      where: { userId, clientRequestId: body.clientRequestId },
    });
    if (existing) return { task: existing, deduplicated: true };
  }

  const settings = body.settings && typeof body.settings === "object" ? body.settings : null;
  try {
    const task = await prisma.agentTask.create({
      data: {
        userId,
        billingUserId,
        projectId,
        taskType: "agent",
        instruction: String(body.instruction || "").slice(0, 4000),
        diffText: body.diffText ? String(body.diffText).slice(0, 200000) : null,
        attachments: Array.isArray(body.attachments) && body.attachments.length
          ? body.attachments
          : null,
        history: Array.isArray(body.history) && body.history.length ? body.history : null,
        settings,
        result: "",
        model: String(body.model || settings?.model || "").slice(0, 80),
        mode: body.mode === "plan" ? "plan" : "build",
        status: "pending",
        costRub: 0,
        agentRole: agentRoles.resolveSlug(String(body.agent_role || "developer")),
        clientRequestId: body.clientRequestId || null,
        terminalLogs: [{ at: new Date().toISOString(), text: "[Queue] Задача создана и ожидает запуска" }],
      },
    });
    return { task, deduplicated: false };
  } catch (err) {
    // Параллельный дубль по уникальному (userId, clientRequestId).
    if (err && err.code === "P2002" && body.clientRequestId) {
      const existing = await prisma.agentTask.findFirst({
        where: { userId, clientRequestId: body.clientRequestId },
      });
      if (existing) return { task: existing, deduplicated: true };
    }
    throw err;
  }
}

async function startDurableFromRun(req, res) {
  const userId = req.user.id;
  const taskId = req.body.taskId || null;
  if (taskId) {
    req.params.id = taskId;
    res.setHeader("Deprecation", "true");
    res.setHeader("Link", '</api/agent/tasks/:id/run>; rel="successor-version"');
    return startTask(req, res);
  }

  let prepared;
  try {
    prepared = await createTaskFromRun(userId, req.body);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || "не удалось создать задачу" });
  }

  const task = prepared.task;
  res.setHeader("Deprecation", "true");
  res.setHeader("Link", '</api/agent/tasks/:id/run>; rel="successor-version"');

  // Идемпотентный повтор: не перезапускаем уже принятую/завершённую задачу.
  if (prepared.deduplicated && ["queued", "running", "completed", "cancelled"].includes(task.status)) {
    return res.status(task.status === "completed" ? 200 : 202).json({
      ok: true,
      taskId: task.id,
      status: task.status,
      deduplicated: true,
    });
  }

  req.params.id = task.id;
  return startTask(req, res);
}

// Durable launch: HTTP только резервирует средства и ставит job в BullMQ.
// Реальное выполнение — agent_worker (см. src/agentWorker.js).
async function startTask(req, res) {
  const taskId = req.params.id;
  const userId = req.user.id;
  const task = await prisma.agentTask.findFirst({ where: { id: taskId, userId } });
  if (!task) return res.status(404).json({ error: "задача не найдена" });
  if (!["pending", "failed"].includes(task.status)) {
    return res.status(409).json({ error: "задача уже выполняется или завершена" });
  }
  if (task.cancelRequested) {
    return res.status(409).json({ error: "задача отменена" });
  }

  const projectMode = task.mode === "plan" ? "plan" : "build";

  // Preflight модели: явный выбор недоступной модели не должен списывать
  // бесплатную попытку и создавать hold, который потом придётся возвращать.
  const profile = await agentSettingsC.getUserSettings(userId).catch(() => ({}));
  const requestedModel = task.model || profile.model || null;
  const modelCheck = await checkModelAvailable(requestedModel);
  if (!modelCheck.ok) {
    return res.status(409).json({
      error: `Модель недоступна: ${modelCheck.reason || "нет доступа к провайдеру"}. Выберите другую модель.`,
      available: modelCheck.available || [],
    });
  }

  // Если у задачи остался старый резерв (например, после падения worker'а),
  // сначала снимаем именно его остаток, чтобы не зарезервировать дважды.
  const billingUserId = task.billingUserId || userId;
  if (Number(task.reservedRub || 0) > 0) {
    const stale = Math.max(0, Number(task.reservedRub) - Number(task.costRub || 0));
    await releaseReservation(billingUserId, stale, { taskId });
  }
  const estimated = await estimateHoldRub({
    instruction: task.instruction,
    diffText: task.diffText || "",
    attachments: Array.isArray(task.attachments) ? task.attachments : [],
    projectMode,
    forceModel: requestedModel || undefined,
    projectId: task.projectId,
    userId,
  });
  const funding = await prepareFunding(billingUserId, estimated, taskId);
  if (!funding.ok) return res.status(funding.status || 402).json({ error: funding.error });
  const holdRub = Number(funding.holdRub || 0);
  const freeAttempt = !!funding.freeAttempt;

  // Task + outbox — одной транзакцией. Если web упадёт после коммита, но до
  // queue.add, outbox переживёт рестарт и job будет поставлен диспетчером.
  const prepared = await prisma.$transaction(async (tx) => {
    const claimed = await tx.agentTask.updateMany({
      where: { id: taskId, userId, status: { in: ["pending", "failed"] } },
      data: {
        status: "queued",
        queuedAt: new Date(),
        startedAt: null,
        finishedAt: null,
        cancelRequested: false,
        leaseUntil: null,
        heartbeatAt: null,
        reservedRub: holdRub,
        freeAttempt,
        result: "",
        costRub: 0,
        terminalLogs: [],
      },
    });
    if (!claimed.count) return null;
    return tx.agentTaskOutbox.create({ data: { taskId } });
  }).catch((err) => {
    console.error("[agent] enqueue transaction:", err.message);
    return null;
  });

  if (!prepared) {
    await releaseReservation(billingUserId, holdRub, { taskId });
    if (freeAttempt) await refundFreeAttempt(billingUserId);
    return res.status(409).json({ error: "задача уже запущена" });
  }

  const { appendTaskEvent } = require("../agentEventStore");
  await appendTaskEvent({
    taskId,
    userId,
    type: "run.queued",
    payload: { status: "queued", text: `[Queue] Задача в очереди${freeAttempt ? " · бесплатная попытка" : ` · hold ${holdRub.toFixed(2)} ₽`}` },
  }).catch(() => {});

  // Немедленная попытка; если Redis недоступен — запись останется pending,
  // диспетчер повторит с backoff, а задача не потеряется.
  const { dispatchById } = require("../agentOutbox");
  const dispatched = await dispatchById(prepared.id).catch((err) => {
    console.error("[agent] outbox dispatch:", err.message);
    return false;
  });
  return res.status(202).json({ ok: true, taskId, status: "queued", dispatched: !!dispatched });
}

// Отмена задачи.
//  - pending/queued: снимаем сразу, освобождаем hold, возвращаем бесплатную
//    попытку (модель ещё не вызывалась), удаляем job из очереди;
//  - running: ставим cancelRequested; worker проверяет флаг между итерациями
//    и tool calls и сам переводит задачу в cancelled.
async function cancelTask(req, res) {
  const taskId = req.params.id;
  const userId = req.user.id;
  const task = await prisma.agentTask.findFirst({
    where: taskAccessWhere(userId, taskId),
    select: { id: true, status: true, reservedRub: true, freeAttempt: true, costRub: true, billingUserId: true },
  });
  if (!task) return res.status(404).json({ error: "задача не найдена" });
  if (["completed", "failed", "cancelled"].includes(task.status)) {
    return res.status(409).json({ error: "задача уже завершена" });
  }

  if (task.status === "running") {
    await prisma.agentTask.updateMany({
      where: { id: taskId, userId, status: "running" },
      data: { cancelRequested: true },
    });
    const { appendTaskEvent } = require("../agentEventStore");
    await appendTaskEvent({
      taskId,
      userId,
      type: "run.cancel_requested",
      payload: { status: "cancelling", text: "[Cancel] Запрошена отмена — агент остановится после текущего шага" },
    }).catch(() => {});
    return res.status(202).json({ ok: true, taskId, status: "cancelling" });
  }

  const updated = await prisma.agentTask.updateMany({
    where: { id: taskId, userId, status: { in: ["pending", "queued"] } },
    data: {
      status: "cancelled",
      cancelRequested: true,
      result: "Задача отменена пользователем",
      reservedRub: 0,
      leaseUntil: null,
      heartbeatAt: null,
      finishedAt: new Date(),
    },
  }).catch(() => ({ count: 0 }));

  if (!updated.count) {
    // Гонка: worker успел забрать задачу между SELECT и UPDATE.
    const fresh = await prisma.agentTask.findFirst({ where: taskAccessWhere(userId, taskId), select: { status: true } });
    if (fresh?.status === "running") {
      await prisma.agentTask.updateMany({
        where: { ...taskAccessWhere(userId, taskId), status: "running" },
        data: { cancelRequested: true },
      });
      return res.status(202).json({ ok: true, taskId, status: "cancelling" });
    }
    return res.status(409).json({ error: "задача уже изменила статус" });
  }

  const cancelBillingUserId = task.billingUserId || userId;
  await releaseReservation(cancelBillingUserId, Number(task.reservedRub || 0), { taskId });
  if (task.freeAttempt && Number(task.costRub || 0) <= 0) await refundFreeAttempt(cancelBillingUserId);

  const { cancelOutboxForTask } = require("../agentOutbox");
  const jobIds = await cancelOutboxForTask(taskId).catch(() => []);
  if (jobIds.length) {
    const { removeAgentTaskJob } = require("../workers/queue");
    for (const jobId of jobIds) await removeAgentTaskJob(jobId);
  }
  const { appendTaskEvent } = require("../agentEventStore");
  await appendTaskEvent({
    taskId,
    userId,
    type: "run.cancelled",
    payload: { status: "cancelled", text: "[Cancel] Задача отменена пользователем" },
  }).catch(() => {});

  return res.status(200).json({ ok: true, taskId, status: "cancelled" });
}


// Список своих задач агента (для личного кабинета). Только свои записи.
// Автор задачи или владелец workspace (кто её оплачивает) видит/отменяет её.
function taskAccessWhere(userId, id) {
  return { id, OR: [{ userId }, { billingUserId: userId }] };
}

async function listTasks(req, res) {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const tasks = await prisma.agentTask.findMany({
    where: { OR: [{ userId: req.user.id }, { billingUserId: req.user.id }] },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      instruction: true,
      result: true,
      model: true,
      mode: true,
      status: true,
      agentRole: true,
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
    where: taskAccessWhere(req.user.id, req.params.id),
    select: {
      id: true,
      instruction: true,
      result: true,
      model: true,
      mode: true,
      status: true,
      agentRole: true,
      terminalLogs: true,
      trace: true,
      costRub: true,
      cached: true,
      projectId: true,
      createdAt: true,
      project: { select: { id: true, name: true } },
    },
  });
  if (!task) return res.status(404).json({ error: "задача не найдена" });
  res.json({ ok: true, task });
}

// Терминал IDE: короткие шаги текущей задачи. Опрос вместо SSE — задача
// выполняется в том же процессе, а логи обновляются по ходу run.
async function getTaskTerminal(req, res) {
  const task = await prisma.agentTask.findFirst({
    where: taskAccessWhere(req.user.id, req.params.id),
    select: {
      id: true,
      status: true,
      result: true,
      costRub: true,
      terminalLogs: true,
    },
  });
  if (!task) return res.status(404).json({ error: "задача не найдена" });
  res.json({
    ok: true,
    task: {
      id: task.id,
      status: task.status,
      costRub: task.costRub,
      result: task.result,
      logs: Array.isArray(task.terminalLogs) ? task.terminalLogs : [],
    },
  });
}

async function getTaskEvents(req, res) {
  const { listTaskEvents } = require("../agentEventStore");
  const events = await listTaskEvents(
    req.params.id,
    req.user.id,
    req.query.after,
    req.query.limit
  );
  if (events === null) return res.status(404).json({ error: "задача не найдена" });
  res.json({ ok: true, events });
}

// Запуск агента. req.user может быть null (гость в демо-режиме — см.
// middleware/chatQuota.js): демо/бесплатные уровни принудительно используют
// FREE_TIER_MODEL (0 ₽), поэтому userId=null просто не на что списывать.
async function run(req, res) {
  let runUserId = null;
  let runTaskId = null;
  let holdRub = 0;
  let freeAttempt = false;
  let selectedTaskModel = "";
  let selectedTaskRole = "developer";
  try {
    const { projectId, taskId, mode, instruction, diffText, attachments, history, settings, agent_role } = req.body;
    const projectMode = mode === "plan" ? "plan" : "build";
    const userId = req.user?.id || null;
    runUserId = userId;
    runTaskId = taskId || null;

    // Авторизованный клиент больше не выполняется в HTTP-процессе: и с
    // taskId, и без него — 202 и тот же durable-контур, что и IDE
    // (outbox → BullMQ → agent_worker). Синхронный путь ниже остаётся только
    // для гостей: AgentTask требует userId, а демо-режим бесплатный.
    if (userId) {
      // Задачу ведёт startTask/finally ниже — не обнулять её hold в finally
      // этого (legacy) запроса.
      runUserId = null;
      runTaskId = null;
      return startDurableFromRun(req, res);
    }

    const roleOverride = agent_role ? agentRoles.resolveSlug(String(agent_role)) : null;
    if (roleOverride) selectedTaskRole = roleOverride;
    const estimatedHold = userId
      ? await estimateHoldRub({ instruction, diffText, attachments, projectMode, forceModel: req.body.settings?.model, projectId, userId })
      : null;
    const funding = await prepareFunding(userId, estimatedHold);
    if (!funding.ok) return res.status(funding.status || 402).json({ error: funding.error });
    holdRub = Number(funding.holdRub || 0);
    freeAttempt = !!funding.freeAttempt;
    const messages = await buildMessages({ instruction, diffText, attachments, userId, projectId, history, settings, agentRole: selectedTaskRole });
    // Model Router: выбираем модель по типу задачи, тарифу, доступности
    const forceModelRaw = selectedTaskModel || await resolveModel(req);
    const temperature = await resolveTemperature(req);
    const userTier = req.chatTier || (req.user ? "free" : "guest");
    const availableModels = await llm.getModelsStatus().catch(() => null);
    const modelPick = pickModelByTask({
      taskType: "agent",
      userTier,
      forceModel: forceModelRaw,
      availableModels,
    });
    const forceModel = selectedTaskModel || modelPick.model;

    // Бюджет и трейс задачи. Для платного запуска бюджет не больше резерва;
    // для бесплатной попытки расход не списывается с баланса.
    const budget = budgetFor(holdRub, !!freeAttempt);
    const trace = new AgentTrace({ userId, projectId, instruction, model: forceModel || "default" });
    trace.event("start", { instruction: instruction?.slice(0, 100), model: forceModel, reason: modelPick.reason, mode: projectMode });
    await appendTaskTerminal(taskId, userId, [
      `[Start] Задача принята · ${projectMode === "plan" ? "только план" : "план и реализация"}`,
      freeAttempt ? "[Free] Бесплатная попытка · списание с баланса не выполняется" : `[Hold] Зарезервировано ${holdRub.toFixed(2)} ₽`,
      "[Think] Анализ проекта и подготовка контекста…",
    ]);

    // 0) Проверка доступности отключена: позволяем gateway самому сделать fallback на mock
    // const modelCheck = await checkModelAvailable(forceModel);

    // 1) Кэш: одинаковый запрос не оплачиваем повторно.
    const cacheKey = cache.key("agent", {
      model: selectedTaskModel || req.body.settings?.model || "",
      mode: projectMode,
      role: selectedTaskRole,
      messages,
    });
    const cached = await cache.get(cacheKey);
    if (cached && !isToolCallText(cached.text)) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId });
      if (taskId) {
        await saveAgentTask({
          userId, projectId, taskId, mode: projectMode, status: "completed",
          instruction, result: cached.text, model: cached.model, costRub: 0, cached: true,
        });
        await appendTaskTerminal(taskId, userId, ["[Cache] Ответ найден в кэше · 0 ₽", "[Done] Задача завершена"]);
      }
      recordEvent(req, res, "agent_task", { cached: true });
      if (runUserId && holdRub > 0) { await releaseReservation(runUserId, holdRub); holdRub = 0; }
      return res.json({ ...cached, cached: true });
    }

    // 2) Живой вызов через Orchestrator (единый цикл для run и runStream)
    const projectDir = await resolveOwnedRepoDir(projectId, userId);
    // В режиме «только план» модель получает контекст проекта, но не получает
    // инструменты записи: план не должен молча менять файлы.
    const agentProjectDir = projectMode === "plan" ? null : projectDir;
    if (agentProjectDir) await gitUtils.ensureGitRepo(agentProjectDir).catch(console.error);
    // Снимок ДО задачи: после ensureGitRepo, чтобы служебные файлы git не
    // считались «изменением агента».
    const beforeSnapshot = agentProjectDir ? await snapshotProject(agentProjectDir) : null;

    const loopResult = await runAgentLoop({
      llm,
      messages,
      projectDir: agentProjectDir,
      userId,
      projectId,
      taskId: taskId || null,
      forceModel,
      temperature,
      budget,
      trace,
      useStream: false,
      maxAttempts: 25,
      strictValidation: true,
      charge: !freeAttempt,
      hold: !freeAttempt,
      allowedTools: getRolePack(selectedTaskRole).allowedTools,
    });

    if (loopResult.error) {
      await appendTaskTerminal(taskId, userId, traceTerminalLines(trace.events).concat([`[Error] ${loopResult.error}`]));
      await saveAgentTask({ userId, projectId, taskId, mode: projectMode, status: "failed", instruction, result: loopResult.error, model: forceModel || "", costRub: budget.costRub }).catch(() => {});
      if (runUserId && holdRub > 0) {
        await releaseReservation(runUserId, Math.max(0, holdRub - Number(budget.costRub || 0)));
        holdRub = 0;
      }
      return res.status(502).json({
        error: loopResult.error,
        budget: loopResult.budget,
        trace: loopResult.trace,
      });
    }

    await appendTaskTerminal(taskId, userId, traceTerminalLines(trace.events));

    const fileCheck = await evaluateFileChanges({
      projectDir: agentProjectDir,
      beforeSnapshot,
      instruction,
      loopResult,
    });
    const resultText = fileCheck.incomplete
      ? (loopResult.fullText ? loopResult.fullText + "\n\n" : "") + fileCheck.notice
      : loopResult.fullText;
    await appendTaskTerminal(taskId, userId, [
      fileCheck.incomplete
        ? `[Test] Проверка изменений: есть замечания${fileCheck.notice ? ` — ${fileCheck.notice.slice(0, 240)}` : ""}`
        : "[Test] Проверка изменений: OK",
    ]);

    const result = {
      text: resultText,
      model: loopResult.result?.model || forceModel || "unknown",
      promptTokens: loopResult.result?.promptTokens || 0,
      outputTokens: loopResult.result?.outputTokens || 0,
      costRub: loopResult.budget.costRub,
      tier: loopResult.result?.tier,
      usedFallback: loopResult.result?.usedFallback,
      // П.1.1: честный признак выполнения + какие файлы реально изменились.
      completed: !fileCheck.incomplete,
      changedFiles: fileCheck.changes ? fileCheck.changes.changedFiles : [],
    };

    // Автокоммит: если агент правил файлы, сохраняем изменения в Git
    if (agentProjectDir && result.text) {
      await gitUtils.commitChanges(agentProjectDir, "Agent: " + instruction.slice(0, 50)).catch(console.error);
    }

    // 3) Кладём в кэш на сутки + сохраняем в историю задач (для кабинета).
    // Незавершённую задачу не кэшируем: иначе «не смог» вернётся из кэша и
    // пользователь не сможет повторить попытку.
    if (!fileCheck.incomplete && !isToolCallText(result.text)) await cache.set(cacheKey, result);
    await saveAgentTask({
      userId,
      projectId,
      taskId,
      mode: projectMode,
      status: fileCheck.incomplete ? "failed" : "completed",
      instruction,
      result: result.text,
      model: result.model,
      costRub: result.costRub,
    });
    await appendTaskTerminal(taskId, userId, [
      `[Done] Задача ${fileCheck.incomplete ? "завершена с замечаниями" : "выполнена"} · ${Number(result.costRub || 0).toFixed(2)} ₽`,
    ]);
    if (runUserId && holdRub > 0) {
      await releaseReservation(runUserId, Math.max(0, holdRub - Number(result.costRub || 0)));
      holdRub = 0;
    }
    recordEvent(req, res, "agent_task", { cached: false });
    trace.event("done", {
      steps: budget.steps,
      costRub: budget.costRub,
      completed: result.completed,
      changedFiles: result.changedFiles.length,
    });
    res.json({
      ...result,
      cached: false,
      budget: budget.report(),
      trace: trace.toJSON(),
    });
  } catch (err) {
    console.error("[agent] run() error:", err.message);
    if (runTaskId && runUserId) {
      await appendTaskTerminal(runTaskId, runUserId, "[Error] Критический сбой выполнения");
      await prisma.agentTask.updateMany({
        where: { id: runTaskId, userId: runUserId },
        data: { status: "failed", reservedRub: 0 },
      }).catch(() => {});
    }
    res.status(502).json({ error: err.message });
  } finally {
    if (runUserId && holdRub > 0) await releaseReservation(runUserId, holdRub);
    if (runTaskId && runUserId) await prisma.agentTask.updateMany({ where: { id: runTaskId, userId: runUserId }, data: { reservedRub: 0 } }).catch(() => {});
  }
}

// Потоковый запуск — та же логика, что в run(), но ответ модели льётся на
// фронтенд по мере генерации (SSE), а не единым JSON после полного ответа.
// Кэш-хиты по-прежнему отдаём одним куском — нет смысла "стримить" то, что
// уже есть целиком и бесплатно.
async function runStream(req, res) {
  let runUserId = null;
  let runTaskId = null;
  let holdRub = 0;
  let freeAttempt = false;
  let selectedTaskModel = "";
  let selectedTaskRole = "developer";
  const { projectId, taskId, mode, instruction, diffText, attachments, history, settings, agent_role } = req.body;
  const projectMode = mode === "plan" ? "plan" : "build";
  const userId = req.user?.id || null;
  runUserId = userId;
  runTaskId = taskId || null;
  // Авторизованный клиент: SSE-путь больше не выполняет агента в web.
  // Получает 202 + taskId и подписывается на /ws/agent/terminal (как IDE).
  if (userId) {
    runUserId = null;
    runTaskId = null;
    return startDurableFromRun(req, res);
  }
  const roleOverride = agent_role ? agentRoles.resolveSlug(String(agent_role)) : null;
  if (roleOverride) selectedTaskRole = roleOverride;

  // Сначала проверяем доступность модели ДО открытия SSE — чтобы клиент
  // получил обычный JSON 400, а не обрывок стрима.
  let forceModel;
  let temperature;
  const estimatedHold = userId
    ? await estimateHoldRub({ instruction, diffText, attachments, projectMode, forceModel: req.body.settings?.model, projectId, userId })
    : null;
  const funding = await prepareFunding(userId, estimatedHold);
  if (!funding.ok) return res.status(funding.status || 402).json({ error: funding.error });
  holdRub = Number(funding.holdRub || 0);
  freeAttempt = !!funding.freeAttempt;
  // Бюджет: платный запуск ограничен резервом, бесплатная попытка не списывает.
  const budget = budgetFor(holdRub, !!freeAttempt);
  const trace = new AgentTrace({ userId, projectId, instruction, model: "pending" });
  try {
    const forceModelRaw = selectedTaskModel || await resolveModel(req);
    temperature = await resolveTemperature(req);
    const userTier = req.chatTier || (req.user ? "free" : "guest");
    const availableModels = await llm.getModelsStatus().catch(() => null);
    const modelPick = pickModelByTask({
      taskType: "agent",
      userTier,
      forceModel: forceModelRaw,
      availableModels,
    });
    forceModel = selectedTaskModel || modelPick.model;
    trace.meta.model = forceModel;
    trace.event("start", { instruction: instruction?.slice(0, 100), model: forceModel, reason: modelPick.reason });
    await appendTaskTerminal(taskId, userId, [
      `[Start] Задача принята · ${projectMode === "plan" ? "только план" : "план и реализация"}`,
      freeAttempt ? "[Free] Бесплатная попытка · списание с баланса не выполняется" : `[Hold] Зарезервировано ${holdRub.toFixed(2)} ₽`,
      "[Think] Анализ проекта и подготовка контекста…",
    ]);
    // Проверка отключена для runStream
  } catch (err) {
    console.error("[agent] runStream pre-check error:", err);
    await releaseReservation(userId);
    if (taskId && userId) {
      await appendTaskTerminal(taskId, userId, "[Error] Критический сбой выполнения");
      await prisma.agentTask.updateMany({ where: { id: taskId, userId }, data: { status: "failed", reservedRub: 0 } }).catch(() => {});
    }
    return res.status(500).json({ error: "внутренняя ошибка сервера" });
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  try {
    const messages = await buildMessages({ instruction, diffText, attachments, userId, projectId, history, settings, agentRole: selectedTaskRole });

    const cacheKey = cache.key("agent", {
      model: selectedTaskModel || req.body.settings?.model || "",
      mode: projectMode,
      role: selectedTaskRole,
      messages,
    });
    const cached = await cache.get(cacheKey);
    if (cached && !isToolCallText(cached.text)) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId });
      if (taskId) {
        await saveAgentTask({
          userId, projectId, taskId, mode: projectMode, status: "completed",
          instruction, result: cached.text, model: cached.model, costRub: 0, cached: true,
        });
        await appendTaskTerminal(taskId, userId, ["[Cache] Ответ найден в кэше · 0 ₽", "[Done] Задача завершена"]);
      }
      send({ type: "delta", delta: cached.text });
      send({ type: "done", ...cached, cached: true });
      return res.end();
    }

    const projectDir = await resolveOwnedRepoDir(projectId, userId);
    const agentProjectDir = projectMode === "plan" ? null : projectDir;
    if (agentProjectDir) await gitUtils.ensureGitRepo(agentProjectDir).catch(console.error);
    const beforeSnapshot = agentProjectDir ? await snapshotProject(agentProjectDir) : null;

    // Единый Orchestrator (useStream: true) — отправляем delta/tool_call через send
    const loopResult = await runAgentLoop({
      llm,
      messages,
      projectDir: agentProjectDir,
      userId,
      projectId,
      taskId: taskId || null,
      forceModel,
      temperature,
      budget,
      trace,
      onEvent: send,
      useStream: true,
      maxAttempts: 25,
      strictValidation: true,
      charge: !freeAttempt,
      hold: !freeAttempt,
      allowedTools: getRolePack(selectedTaskRole).allowedTools,
    });

    if (loopResult.error) {
      send({ type: "error", error: loopResult.error });
      await appendTaskTerminal(taskId, userId, traceTerminalLines(trace.events).concat([`[Error] ${loopResult.error}`]));
      if (taskId && userId) {
        await prisma.agentTask.updateMany({
          where: { id: taskId, userId },
          data: { status: "failed", reservedRub: 0 },
        }).catch(() => {});
      }
      if (runUserId && holdRub > 0) { await releaseReservation(runUserId, holdRub); holdRub = 0; }
      return res.end();
    }

    await appendTaskTerminal(taskId, userId, traceTerminalLines(trace.events));

    const fileCheck = await evaluateFileChanges({
      projectDir: agentProjectDir,
      beforeSnapshot,
      instruction,
      loopResult,
    });
    let finalText = loopResult.fullText || "";
    if (fileCheck.incomplete) {
      const notice = "\n\n" + fileCheck.notice;
      send({ type: "delta", delta: notice });
      finalText += notice;
    }
    await appendTaskTerminal(taskId, userId, [
      fileCheck.incomplete
        ? `[Test] Проверка изменений: есть замечания${fileCheck.notice ? ` — ${fileCheck.notice.slice(0, 240)}` : ""}`
        : "[Test] Проверка изменений: OK",
    ]);

    const finalDoneEvent = {
      model: loopResult.result?.model || forceModel || "unknown",
      promptTokens: loopResult.result?.promptTokens || 0,
      outputTokens: loopResult.result?.outputTokens || 0,
      costRub: loopResult.budget.costRub,
      tier: loopResult.result?.tier,
      usedFallback: loopResult.result?.usedFallback,
      // П.1.1: честный признак выполнения + какие файлы реально изменились.
      completed: !fileCheck.incomplete,
      changedFiles: fileCheck.changes ? fileCheck.changes.changedFiles : [],
    };

    // Автокоммит после успешного завершения стрима
    if (agentProjectDir && finalText) {
      await gitUtils.commitChanges(agentProjectDir, "Agent: " + instruction.slice(0, 50)).catch(console.error);
    }

    trace.event("done", {
      steps: budget.steps,
      costRub: budget.costRub,
      completed: finalDoneEvent.completed,
      changedFiles: finalDoneEvent.changedFiles.length,
    });
    if (runUserId && holdRub > 0) {
      await releaseReservation(runUserId, Math.max(0, holdRub - Number(budget.costRub || 0)));
      holdRub = 0;
    }
    send({
      type: "done",
      ...finalDoneEvent,
      budget: loopResult.budget,
      trace: loopResult.trace,
    });
    // Незавершённую задачу не кэшируем — иначе «не смог» вернётся из кэша.
    if (!fileCheck.incomplete) {
      await cache.set(cacheKey, {
        text: finalText,
        model: finalDoneEvent.model,
        promptTokens: finalDoneEvent.promptTokens,
        outputTokens: finalDoneEvent.outputTokens,
        costRub: finalDoneEvent.costRub,
        completed: true,
        changedFiles: finalDoneEvent.changedFiles,
      });
    }
    await saveAgentTask({
      userId,
      projectId,
      taskId,
      mode: projectMode,
      status: fileCheck.incomplete ? "failed" : "completed",
      instruction,
      result: finalText,
      model: finalDoneEvent.model,
      costRub: finalDoneEvent.costRub,
    });
    await appendTaskTerminal(taskId, userId, [
      `[Done] Задача ${fileCheck.incomplete ? "завершена с замечаниями" : "выполнена"} · ${Number(finalDoneEvent.costRub || 0).toFixed(2)} ₽`,
    ]);
    if (runUserId && holdRub > 0) {
      await releaseReservation(runUserId, Math.max(0, holdRub - Number(finalDoneEvent.costRub || 0)));
      holdRub = 0;
    }
  } catch (err) {
    console.error("[agent] runStream error:", err);
    const msg = (err.name === 'TimeoutError' || (err.message && err.message.includes('timeout')))
      ? 'Сервис ИИ не ответил вовремя. Попробуйте позже.'
      : 'Не удалось получить ответ от ИИ. Попробуйте позже.';
    send({ type: "error", error: msg });
    if (runTaskId && runUserId) {
      await appendTaskTerminal(runTaskId, runUserId, "[Error] Критический сбой выполнения");
      await prisma.agentTask.updateMany({
        where: { id: runTaskId, userId: runUserId },
        data: { status: "failed", reservedRub: 0 },
      }).catch(() => {});
    }
  } finally {
    if (runUserId && holdRub > 0) await releaseReservation(runUserId, holdRub);
    if (runTaskId && runUserId) await prisma.agentTask.updateMany({ where: { id: runTaskId, userId: runUserId }, data: { reservedRub: 0 } }).catch(() => {});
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
    if (projectId) {
      const role = await workspaceAccess.roleForProject(projectId, userId).catch(() => null);
      if (!role || !workspaceAccess.atLeast(role.role, "editor")) {
        return res.status(403).json({ error: "нет доступа к проекту" });
      }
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
    const task = await prisma.agentTask.findFirst({ where: taskAccessWhere(req.user.id, id) });
    if (!task) return res.status(404).json({ error: "задача не найдена" });
    await prisma.agentTask.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    console.error("[agent] deleteTask error:", err);
    res.status(500).json({ error: "ошибка удаления" });
  }
}

module.exports = { deleteTask, quote, run, runStream, runSchema, buildMessages, listTasks, getTask, getTaskTerminal, getTaskEvents, saveAgentTask, createTask, createTaskSchema, startTask, cancelTask, listTemplates, compress };
