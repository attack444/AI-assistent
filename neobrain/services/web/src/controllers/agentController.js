// =============================================================================
//  AI-АГЕНТ: правки кода через diff + прозрачная стоимость.
//
//  Поток:
//    1) /api/agent/quote  — считаем цену задачи ДО запуска (клиент подтверждает).
//    2) /api/agent/run    — собираем контекст (только git diff!), проверяем кэш,
//       вызываем модель через gateway, списываем деньги, логируем расход.
// =============================================================================
const { z } = require("zod");
const llm = require("../llm");
const cache = require("../middleware/cache");
const { collectDiff, diffToPrompt } = require("../utils/diff");

const runSchema = z.object({
  projectId: z.string().uuid().optional(),
  instruction: z.string().min(3, "опиши задачу"),
  // Для diff-режима: либо путь к репозиторию на сервере, либо готовый diff-текст.
  repoDir: z.string().optional(),
  diffText: z.string().optional(),
});

// Построить сообщения для модели из инструкции и diff.
async function buildMessages({ instruction, repoDir, diffText }) {
  let userContent;
  if (repoDir) {
    const diff = await collectDiff(repoDir); // берём git diff из репозитория
    userContent = diffToPrompt(diff, instruction);
  } else if (diffText) {
    userContent = diffToPrompt({ files: [{ file: "changes", status: "M", patch: diffText }] }, instruction);
  } else {
    userContent = `Задача: ${instruction}`;
  }
  return [
    { role: "system", content: "Ты — аккуратный senior-инженер. Отвечай патчем в формате diff." },
    { role: "user", content: userContent },
  ];
}

// Смета цены (для кнопки «Показать цену» перед запуском).
async function quote(req, res) {
  const { instruction = "", diffText = "" } = req.body || {};
  const q = await llm.quote({
    taskType: "agent",
    inputText: `${instruction}\n${diffText}`,
    expectedOutputTokens: 1500,
  });
  res.json(q);
}

// Запуск агента.
async function run(req, res) {
  try {
    const { projectId, instruction, repoDir, diffText } = req.body;
    const messages = await buildMessages({ instruction, repoDir, diffText });

    // 1) Кэш: одинаковый запрос не оплачиваем повторно.
    const cacheKey = cache.key("agent", messages);
    const cached = await cache.get(cacheKey);
    if (cached) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId: req.user.id, projectId });
      return res.json({ ...cached, cached: true });
    }

    // 2) Живой вызов модели (gateway сам выберет модель и посчитает цену).
    const result = await llm.complete({
      taskType: "agent",
      messages,
      userId: req.user.id,
      projectId,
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
  const { projectId, instruction, repoDir, diffText } = req.body;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  try {
    const messages = await buildMessages({ instruction, repoDir, diffText });
    const cacheKey = cache.key("agent", messages);
    const cached = await cache.get(cacheKey);
    if (cached) {
      await llm.logCached({ taskType: "agent", model: cached.model, userId: req.user.id, projectId });
      send({ type: "delta", delta: cached.text });
      send({ type: "done", ...cached, cached: true });
      return res.end();
    }

    let fullText = "";
    for await (const event of llm.completeStream({ taskType: "agent", messages, userId: req.user.id, projectId })) {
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
