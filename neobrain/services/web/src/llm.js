// =============================================================================
//  Клиент к llm-gateway + запись расхода токенов в БД.
//  Всё общение web-сервиса с моделями идёт ТОЛЬКО через эту функцию,
//  чтобы каждая задача автоматически логировалась (экономика/биллинг).
// =============================================================================
const crypto = require("crypto");
const config = require("./config");
const prisma = require("./db");
const billingLedger = require("./billingLedger");
const { hasImages } = require("./utils/visionParts");

// Модель для сообщений с картинками. deepseek-flash — vision-модель DeepSeek
// на том же ключе, что и deepseek-chat (подробности в llm-gateway/src/models.js).
// Если появится Claude-ключ — здесь можно расширить на выбор провайдера.
const VISION_MODEL = "deepseek-flash";

// L11-FIX.2: заголовки для вызовов к llm-gateway — общий bearer-токен,
// чтобы платные эндпоинты шлюза (quote/complete/stream) не были открыты
// любому контейнеру в ai-net.
function gatewayHeaders(extra = {}) {
  const headers = { "Content-Type": "application/json", ...extra };
  if (config.llmGatewayToken) {
    headers.Authorization = `Bearer ${config.llmGatewayToken}`;
  }
  return headers;
}

// -----------------------------------------------------------------------------
//  Дедупликация одинаковых промптов (ai_cache, PostgreSQL) — ПЕРЕД тем как
//  дёргать платный API Claude/DeepSeek: нормализуем пробелы, считаем MD5,
//  ищем такой же хэш за последние 48 часов. Если нашли — отдаём готовый
//  ответ без обращения к провайдеру (и без списания с баланса клиента).
//
//  Не кэшируем taskType "agent": там промпт включает diff/контекст чужого
//  кода, и подсунуть клиенту A чужой закэшированный "отредактированный
//  файл" от клиента B — это не экономия, а баг с реальными последствиями.
// -----------------------------------------------------------------------------
const CACHE_WINDOW_HOURS = 48;
const CACHE_EXCLUDED_TASK_TYPES = new Set(["agent"]);

function normalizePromptForHash(messages) {
  return (messages || [])
    .map((m) => `${m.role}:${String(m.content || "").replace(/\s+/g, " ").trim()}`)
    .join("\n");
}

function promptHash(taskType, messages) {
  const normalized = normalizePromptForHash(messages);
  return crypto.createHash("md5").update(`${taskType}|${normalized}`).digest("hex");
}

async function findCachedResponse(taskType, messages) {
  const hash = promptHash(taskType, messages);
  const since = new Date(Date.now() - CACHE_WINDOW_HOURS * 60 * 60 * 1000);
  return prisma.aiCache.findFirst({
    where: { promptHash: hash, createdAt: { gte: since } },
  });
}

async function saveCachedResponse(taskType, messages, model, responseText) {
  const hash = promptHash(taskType, messages);
  await prisma.aiCache
    .upsert({
      where: { promptHash: hash },
      update: { model, response: responseText, taskType, createdAt: new Date() },
      create: { promptHash: hash, taskType, model, response: responseText },
    })
    .catch((err) => console.error("[ai_cache] не удалось сохранить:", err.message));

  // Дешёвая ленивая уборка вместо отдельного cron: раз на ~50 сохранений
  // подчищаем записи старше окна дедупликации, чтобы таблица не росла вечно.
  if (Math.random() < 0.02) {
    const staleBefore = new Date(Date.now() - CACHE_WINDOW_HOURS * 60 * 60 * 1000);
    prisma.aiCache.deleteMany({ where: { createdAt: { lt: staleBefore } } }).catch(() => {});
  }
}

// Предварительная смета (цена ДО запуска задачи) — для показа клиенту.
async function quote({ taskType, inputText, expectedOutputTokens, forceModel }) {
  const resp = await fetch(`${config.llmGatewayUrl}/quote`, {
    signal: AbortSignal.timeout(30000),
    method: "POST",
    headers: gatewayHeaders(),
    body: JSON.stringify({ taskType, inputText, expectedOutputTokens, forceModel }),
  });
  return resp.json();
}

// Выполнить задачу через gateway и записать расход в token_logs.
// cached-результат (см. middleware/cache.js И ai_cache ниже) логируем costRub=0.
// temperature — опционально, «температура» генерации (см. настройки чата).
// tools — нативные описания инструментов (OpenAI/DeepSeek function calling);
// без них модель не может вызывать write_file/edit_file, и агент «описывает»
// работу вместо того, чтобы её делать.
// Единая точка списания. charge=false — бесплатная попытка/гость.
// hold=true — списываем только из уже замороженного reservedRub.
async function billUsage({ userId, projectId, taskId = null, taskType, model, promptTokens, outputTokens, costRub, charge, hold }) {
  if (!charge) {
    await prisma.tokenLog.create({
      data: {
        userId: userId || null, projectId: projectId || null,
        taskType: taskType || "default", model: model || "free",
        promptTokens: promptTokens || 0, outputTokens: outputTokens || 0,
        costRub: 0, cached: false,
      },
    }).catch(() => {});
    return;
  }
  if (!userId) {
    await prisma.tokenLog.create({
      data: {
        userId: null, projectId: projectId || null,
        taskType: taskType || "default", model: model || "unknown",
        promptTokens: promptTokens || 0, outputTokens: outputTokens || 0,
        costRub: 0, cached: false,
      },
    }).catch(() => {});
    return;
  }
  const cost = Math.max(0, Number(costRub) || 0);
  let tokenLogId = null;
  let debitAmount = 0;
  await prisma.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { balanceRub: true, reservedRub: true } });
    if (!u) return;
    const balance = Number(u.balanceRub || 0);
    const reserved = Number(u.reservedRub || 0);
    const cap = hold ? Math.min(balance, reserved) : balance;
    const debit = Math.min(cost, cap);
    if (debit > 0) {
      const where = hold
        ? { id: userId, balanceRub: { gte: debit }, reservedRub: { gte: debit } }
        : { id: userId, balanceRub: { gte: debit } };
      const updated = await tx.user.updateMany({
        where,
        data: {
          balanceRub: { decrement: debit },
          ...(hold ? { reservedRub: { decrement: debit } } : {}),
        },
      });
      const log = await tx.tokenLog.create({
        data: {
          userId, projectId: projectId || null, taskType: taskType || "default",
          model: model || "unknown", promptTokens: promptTokens || 0,
          outputTokens: outputTokens || 0, costRub: updated.count ? debit : 0, cached: false,
        },
      });
      tokenLogId = log.id;
      debitAmount = updated.count ? debit : 0;
      return;
    }
    const log = await tx.tokenLog.create({
      data: {
        userId, projectId: projectId || null, taskType: taskType || "default",
        model: model || "unknown", promptTokens: promptTokens || 0,
        outputTokens: outputTokens || 0, costRub: 0, cached: false,
      },
    });
    tokenLogId = log.id;
  });
  if (tokenLogId && debitAmount > 0) {
    await billingLedger.recordDebit({
      userId,
      taskId,
      amountRub: debitAmount,
      tokenLogId,
      meta: { model, taskType, promptTokens, outputTokens },
    });
  }
}

async function complete({ taskType, messages, userId, projectId, taskId = null, forceModel, temperature, tools, charge = true, hold = false }) {
  // Vision: картинки идут только в deepseek-flash (провайдер с vision на том же
  // ключе). Кэш для изображений отключаем — data-URL раздувают ключи, а ответ
  // должен зависеть от картинки, а не от старого совпадения текста.
  const withImages = hasImages(messages);
  if (withImages) forceModel = VISION_MODEL;
  const cacheEligible = !withImages && !forceModel && !CACHE_EXCLUDED_TASK_TYPES.has(taskType);
  if (cacheEligible) {
    const hit = await findCachedResponse(taskType, messages);
    if (hit) {
      await logCached({ taskType, model: hit.model, userId, projectId });
      return {
        ok: true,
        model: hit.model,
        tier: "cache",
        text: hit.response,
        promptTokens: 0,
        outputTokens: 0,
        costRub: 0,
        cached: true,
      };
    }
  }

  const resp = await fetch(`${config.llmGatewayUrl}/complete`, {
    signal: AbortSignal.timeout(30000),
    method: "POST",
    headers: gatewayHeaders(),
    body: JSON.stringify({ taskType, messages, forceModel, temperature, tools }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`gateway ${resp.status}: ${body.slice(0, 200)}`);
  }
  const r = await resp.json();

  // Оплата: для AgentTask у пользователя уже заморожен резерв. Списываем
  // только из резерва и только в пределах остатка — баланс физически не уходит
  // в минус. Для остальных вызовов — в пределах текущего баланса.
  await billUsage({
    userId, projectId, taskId, taskType, model: r.model,
    promptTokens: r.promptTokens, outputTokens: r.outputTokens, costRub: r.costRub,
    charge, hold,
  });

  if (cacheEligible && r.text) {
    await saveCachedResponse(taskType, messages, r.model, r.text);
  }

  return r;
}

// Потоковая версия complete(): отдаёт async-generator событий
// {type:"delta"|"done"|"error", ...} — тот же контракт, что и у gateway,
// плюс запись биллинга в token_logs/balanceRub после получения финального
// события "done" (сумма токенов известна только когда ответ модели завершён).
async function* completeStream({ taskType, messages, userId, projectId, taskId = null, forceModel, temperature, tools, charge = true, hold = false }) {
  // Vision: как в complete() — картинки → deepseek-flash, без кэша.
  const withImages = hasImages(messages);
  if (withImages) forceModel = VISION_MODEL;
  const cacheEligible = !withImages && !forceModel && !CACHE_EXCLUDED_TASK_TYPES.has(taskType);
  if (cacheEligible) {
    const hit = await findCachedResponse(taskType, messages);
    if (hit) {
      await logCached({ taskType, model: hit.model, userId, projectId });
      yield { type: "delta", model: hit.model, delta: hit.response };
      yield {
        type: "done",
        model: hit.model,
        tier: "cache",
        promptTokens: 0,
        outputTokens: 0,
        costRub: 0,
        usedFallback: false,
      };
      return;
    }
  }

  const resp = await fetch(`${config.llmGatewayUrl}/complete/stream`, {
    method: "POST",
    headers: gatewayHeaders(),
    body: JSON.stringify({ taskType, messages, forceModel, temperature, tools }),
  });
  if (!resp.ok || !resp.body) {
    const body = await resp.text().catch(() => "");
    throw new Error(`gateway ${resp.status}: ${body.slice(0, 200)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalEvent = null;
  let fullText = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const line = part.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      let event;
      try {
        event = JSON.parse(line.slice(6));
      } catch {
        continue;
      }
      if (event.type === "error") throw new Error(event.error);
      if (event.type === "delta") fullText += event.delta || "";
      if (event.type === "done") finalEvent = event;
      yield event;
    }
  }

  if (finalEvent) {
    await billUsage({
      userId, projectId, taskId, taskType, model: finalEvent.model,
      promptTokens: finalEvent.promptTokens, outputTokens: finalEvent.outputTokens,
      costRub: finalEvent.costRub, charge, hold,
    });
    if (cacheEligible && fullText) {
      await saveCachedResponse(taskType, messages, finalEvent.model, fullText);
    }
  }
}

// Записать «бесплатный» лог для ответа, отданного из кэша (стоимость 0).
async function logCached({ taskType, model, userId, projectId }) {
  await prisma.tokenLog.create({
    data: {
      userId: userId || null,
      projectId: projectId || null,
      taskType: taskType || "default",
      model: model || "cache",
      promptTokens: 0,
      outputTokens: 0,
      costRub: 0,
      cached: true,
    },
  });
}


// Статус моделей из gateway (для UI выбора модели).
// Кэшируем на 30 секунд, чтобы не дергать gateway на каждый рендер.
let _modelsCache = { at: 0, data: null };
async function getModelsStatus() {
  const now = Date.now();
  if (_modelsCache.data && now - _modelsCache.at < 30_000) return _modelsCache.data;
  try {
    const resp = await fetch(`${config.llmGatewayUrl}/models`, {
      headers: gatewayHeaders(),
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    _modelsCache = { at: now, data: data.status || [] };
    return _modelsCache.data;
  } catch (err) {
    console.error("[llm] getModelsStatus error:", err.message);
    return null;
  }
}

module.exports = { quote, complete, completeStream, logCached, promptHash, normalizePromptForHash, getModelsStatus };
