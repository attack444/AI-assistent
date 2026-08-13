// =============================================================================
//  AI-АГЕНТ: правки кода через diff + прозрачная стоимость.
//
//  Поток:
//    1) /api/agent/quote  — считаем цену задачи ДО запуска (клиент подтверждает).
//    2) /api/agent/run    — собираем контекст (только git diff!), проверяем кэш,
//       вызываем модель через gateway, списываем деньги, логируем расход.
// =============================================================================
const path = require("path");
const fs = require("fs");
const { z } = require("zod");
const llm = require("../llm");
const cache = require("../middleware/cache");
const config = require("../config");
const prisma = require("../db");
const { collectDiff, diffToPrompt } = require("../utils/diff");
const { forceModelForTier } = require("../middleware/chatQuota");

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

// Построить сообщения для модели из инструкции, diff (свой проект или ручной
// текст) и приложенных файлов.
async function buildMessages({ instruction, diffText, attachments, userId, projectId }) {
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
  return [
    { role: "system", content: "Ты — аккуратный senior-инженер. Отвечай патчем в формате diff." },
    { role: "user", content: userContent },
  ];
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

// Запуск агента. req.user может быть null (гость в демо-режиме — см.
// middleware/chatQuota.js): демо/бесплатные уровни принудительно используют
// FREE_TIER_MODEL (0 ₽), поэтому userId=null просто не на что списывать.
async function run(req, res) {
  try {
    const { projectId, instruction, diffText, attachments } = req.body;
    const userId = req.user?.id || null;
    const forceModel = forceModelForTier(req);
    const messages = await buildMessages({ instruction, diffText, attachments, userId, projectId });

    // 1) Кэш: одинаковый запрос не оплачиваем повторно.
    const cacheKey = cache.key("agent", messages);
    const cached = await cache.get(cacheKey);
    if (cached) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId });
      return res.json({ ...cached, cached: true });
    }

    // 2) Живой вызов модели (gateway сам выберет модель и посчитает цену,
    // если forceModel не задан).
    const result = await llm.complete({
      taskType: "agent",
      messages,
      userId,
      projectId,
      forceModel,
    });

    // 3) Кладём в кэш на сутки.
    await cache.set(cacheKey, result);
    res.json({ ...result, cached: false });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
}

// Потоковый запуск — та же логика, что в run(), но ответ модели льётся на
// фронтенд по мере генерации (SSE), а не единым JSON после полного ответа.
// Кэш-хиты по-прежнему отдаём одним куском — нет смысла "стримить" то, что
// уже есть целиком и бесплатно.
async function runStream(req, res) {
  const { projectId, instruction, diffText, attachments } = req.body;
  const userId = req.user?.id || null;
  const forceModel = forceModelForTier(req);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  try {
    const messages = await buildMessages({ instruction, diffText, attachments, userId, projectId });
    const cacheKey = cache.key("agent", messages);
    const cached = await cache.get(cacheKey);
    if (cached) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId, projectId });
      send({ type: "delta", delta: cached.text });
      send({ type: "done", ...cached, cached: true });
      return res.end();
    }

    let fullText = "";
    for await (const event of llm.completeStream({ taskType: "agent", messages, userId, projectId, forceModel })) {
      if (event.type === "delta") fullText += event.delta;
      send(event);
      if (event.type === "done") {
        await cache.set(cacheKey, { text: fullText, model: event.model, promptTokens: event.promptTokens, outputTokens: event.outputTokens, costRub: event.costRub });
      }
    }
  } catch (err) {
    send({ type: "error", error: err.message });
  } finally {
    res.end();
  }
}

module.exports = { quote, run, runStream, runSchema, buildMessages };
