// =============================================================================
//  Orchestrator: единый цикл агента (план → tool calls → verify → ответ).
//
//  Работает в двух режимах:
//    useStream=true  — через llm.completeStream, отправляет delta/event клиенту.
//    useStream=false — через llm.complete, блокирующий вызов.
//
//  Инструменты (2026-10-31): модель получает их НАТИВНО (function calling,
//  см. agentToolSchemas.js) — раньше она «угадывала» вызов по тексту ответа,
//  отвечала прозой, и задача заканчивалась без изменений файлов (приёмка 0/5).
//  Текстовый JSON-формат {"tool":..,"args":..} оставлен как fallback для
//  моделей без поддержки tools.
//
//  Строгий цикл: после write_file/edit_file автоматически:
//    1. test_site (JSDOM, JS-синтаксис)
//    2. verify_code (ESLint + html-validate + code_validator)
//  Если ошибки — возвращаются модели в feedback, попытка повторяется.
//
//  Бюджет: maxSteps / maxCostRub / maxDurationMs → прерывание.
//  Лимит итераций: 25 на задачу; повтор того же инструмента с теми же
//  аргументами останавливает цикл (защита от бесконечного «залипания»).
//  Трейс: все шаги (llm_call, tool_call, verify, error) → AgentTrace.
// =============================================================================

const { getAgentTools } = require("./agentToolSchemas");

// Ленивый импорт runTool: чтобы тесты Orchestrator могли работать
// без jsdom (он нужен только для test_site/verify_code внутри runTool).
// Ленивый импорт reviewer: требует llm (который в тестах — stub).
let _reviewCode = null;
function getReviewer() {
  if (_reviewCode) return _reviewCode;
  try {
    _reviewCode = require("./agentReviewer").reviewCode;
  } catch (err) {
    _reviewCode = async () => ({ ok: true, issues: [], reason: "stubbed" });
  }
  return _reviewCode;
}

let _runTool = null;
function getRunTool() {
  if (_runTool) return _runTool;
  try {
    _runTool = require("./agentTools").runTool;
  } catch (err) {
    // В тестах без jsdom — stub, который возвращает ok:true (пропускаем проверки).
    _runTool = async (toolName) => ({ ok: true, message: "stubbed: " + toolName });
  }
  return _runTool;
}

const DEFAULT_MAX_ITERATIONS = 25;

// Стабильная сериализация аргументов для защиты от повторов: ключи объекта
// сортируем, чтобы {"a":1,"b":2} и {"b":2,"a":1} считались одним вызовом.
function stableStringify(value) {
  try {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
    const keys = Object.keys(value).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
  } catch (e) {
    return String(value);
  }
}

// Разбор старого текстового формата: {"tool": "write_file", "args": {...}}.
function parseLegacyToolCall(text) {
  try {
    const cleaned = String(text || "").trim().replace(/^```(json)?\n?/, "").replace(/\n?```$/, "");
    if (!cleaned.startsWith("{")) return null;
    const parsed = JSON.parse(cleaned);
    if (parsed && parsed.tool && parsed.args) return { tool: parsed.tool, args: parsed.args };
  } catch (e) {
    /* это не JSON — финальный ответ */
  }
  return null;
}

// Нормализуем нативные tool_calls DeepSeek/OpenAI к общему виду.
function normalizeNativeToolCalls(toolCalls, iteration) {
  const out = [];
  (Array.isArray(toolCalls) ? toolCalls : []).forEach((tc, i) => {
    const fn = (tc && tc.function) || {};
    let args = {};
    let argsError = null;
    const rawArgs = fn.arguments;
    try {
      if (rawArgs == null || rawArgs === "") args = {};
      else if (typeof rawArgs === "string") args = JSON.parse(rawArgs);
      else if (typeof rawArgs === "object") args = rawArgs;
      else throw new Error("аргументы не строка и не объект");
    } catch (err) {
      argsError = "Не удалось разобрать аргументы инструмента: " + err.message;
    }
    out.push({
      id: (tc && tc.id) || "call_" + (iteration + 1) + "_" + (i + 1),
      name: fn.name || "",
      args,
      argsError,
      native: true,
    });
  });
  return out;
}

// Проверки после записи файла: синтаксис/вёрстка + визуал + reviewer.
// Возвращает текст для модели (пустая строка — проблем нет и сказать нечего).
async function postWriteChecks({
  writtenPaths,
  projectDir,
  projectId,
  userId,
  llm,
  trace,
  onEvent,
}) {
  let extraFeedback = "";
  const runTool = getRunTool();

  onEvent({ type: "tool_call", tool: "verify_code", args: {} });
  const testRes = await runTool("test_site", { html_file: "index.html" }, projectDir);
  const verifyRes = await runTool("verify_code", {}, projectDir);
  const verifyOk = testRes.ok && verifyRes.ok;
  const errs = [
    ...(testRes.errors || (testRes.error ? [testRes.error] : [])),
    ...(verifyRes.errors || []).map((e) => `${e.file}:${e.line} [${e.rule}] ${e.message}`),
  ].filter(Boolean).slice(0, 5);

  trace.verify({ ok: verifyOk, errors: errs });
  if (!verifyOk) {
    extraFeedback += `\n\n[СИСТЕМА] ⚠️ Найдены ошибки (test_site + verify_code):\n- ${errs.join("\n- ")}\nТы ОБЯЗАН исправить их.`;
  } else {
    extraFeedback += `\n\n[СИСТЕМА] ✅ Код прошёл проверки (test_site + ESLint + html-validate).`;
  }

  // Визуальная проверка: скриншоты + переполнение/битые картинки/ошибки.
  if (projectId && userId) {
    onEvent({ type: "tool_call", tool: "visual_check", args: {} });
    const visual = await runTool("visual_check", {}, { projectDir, projectId, userId });
    if (visual && visual.ok) {
      const problems = [];
      for (const v of visual.views || []) {
        const m = v.metrics || {};
        if (m.overflowX) problems.push(`${v.kind}: горизонтальное переполнение`);
        if (m.brokenImages) problems.push(`${v.kind}: битых картинок ${m.brokenImages}`);
        if (v.errors && v.errors.length) problems.push(`${v.kind}: ошибок в консоли ${v.errors.length}`);
      }
      if (problems.length) {
        extraFeedback += `\n\n[СИСТЕМА] ⚠️ Визуальная проверка нашла проблемы:\n- ${problems.join("\n- ")}\nПроверь вёрстку и исправь. Скриншоты сохранены.`;
      } else {
        extraFeedback += `\n\n[СИСТЕМА] ✅ Визуальная проверка: переполнения, битых картинок и ошибок консоли нет.`;
      }
    }
  }

  // Sub-agent Reviewer (Phase 4.4): для кода независимо от verify_code.
  // verify_code (ESLint+html-validate) проверяет синтаксис/структуру, а
  // reviewer ищет ЛОГИЧЕСКИЕ и БЕЗОПАСНОСТНЫЕ проблемы, которые ESLint не
  // видит (null checks, race conditions, injection). Особенно нужен, когда
  // verify_code упал: код парсится, но содержит баг.
  // Для HTML/CSS/MD reviewer бессмысленен — пропускаем.
  const reviewPaths = writtenPaths
    .filter((p) => /\.(js|jsx|mjs|cjs|ts|tsx|py|go|rb|php)$/i.test(p))
    .slice(0, 3);

  for (const writtenPath of reviewPaths) {
    let reviewContent = "";
    try {
      const fsProm = require("fs/promises");
      const pathMod = require("path");
      reviewContent = await fsProm.readFile(pathMod.join(projectDir, writtenPath), "utf8");
    } catch (e) {
      /* файл не прочитать — пропускаем reviewer */
    }
    if (!reviewContent) continue;

    console.log("[reviewer] start: " + writtenPath + " (" + reviewContent.length + " chars)");
    onEvent({ type: "tool_call", tool: "reviewer", args: { path: writtenPath } });
    const reviewStart = Date.now();
    const reviewRes = await getReviewer()({
      llm,
      content: reviewContent,
      filename: writtenPath,
      userId,
      projectId,
    });
    console.log(
      "[reviewer] result: ok=" + reviewRes.ok +
      " issues=" + ((reviewRes.issues || []).length) +
      " model=" + (reviewRes.model || "?") +
      " cost=" + (reviewRes.costRub || 0)
    );
    trace.event("subagent_review", {
      ok: reviewRes.ok,
      issuesCount: (reviewRes.issues || []).length,
      model: reviewRes.model,
      costRub: reviewRes.costRub,
      durationMs: Date.now() - reviewStart,
    });
    if (reviewRes.ok && Array.isArray(reviewRes.issues) && reviewRes.issues.length > 0) {
      onEvent({
        type: "subagent_review",
        issues: reviewRes.issues,
        model: reviewRes.model,
        path: writtenPath,
      });
      const formatted = reviewRes.issues
        .map((i) => `- [${i.severity}] строка ${i.line}: ${i.message}${i.suggestion ? " → " + i.suggestion : ""}`)
        .join("\n");
      extraFeedback += `\n\n[REVIEWER] Замечания к ${writtenPath}:\n${formatted}\n
Исправь те, что считаешь критичными, или объясни, почему они не относятся к делу.`;
    }
  }

  return extraFeedback;
}

/**
 * Запуск цикла агента.
 * @param {object} opts
 * @param {object} opts.llm — { complete, completeStream }
 * @param {Array}  opts.messages — начальные сообщения (system + history + user)
 * @param {string} [opts.projectDir] — путь к проекту (для инструментов)
 * @param {string} [opts.userId]
 * @param {string} [opts.projectId]
 * @param {string} [opts.forceModel]
 * @param {number} [opts.temperature]
 * @param {object} opts.budget — AgentBudget
 * @param {object} opts.trace — AgentTrace
 * @param {function} [opts.onEvent] — callback для SSE (delta, tool_call, error)
 * @param {boolean} [opts.useStream=false]
 * @param {number} [opts.maxAttempts=25] — лимит итераций (LLM-вызовов) на задачу
 * @param {number} [opts.maxIterations] — явный лимит итераций (приоритетнее)
 * @param {boolean} [opts.strictValidation=true]
 * @returns {Promise<{result, fullText, budget, trace, iterations, error?}>}
 */
async function runAgentLoop({
  llm,
  messages,
  projectDir = null,
  userId = null,
  projectId = null,
  forceModel = null,
  temperature = undefined,
  budget,
  trace,
  onEvent = () => {},
  useStream = false,
  maxAttempts = DEFAULT_MAX_ITERATIONS,
  maxIterations = null,
  strictValidation = true,
}) {
  const tools = projectDir ? getAgentTools() : undefined;
  const iterationLimit = Math.max(1, Number(maxIterations || maxAttempts) || DEFAULT_MAX_ITERATIONS);
  let currentMessages = [...messages];
  let fullText = "";
  let lastDoneEvent = null;
  let iterations = 0;
  let stopReason = null;
  const seenToolCalls = new Set();

  for (let iteration = 0; iteration < iterationLimit; iteration++) {
    iterations = iteration + 1;
    let iterationText = "";
    let buffer = "";
    let isJson = null;
    let doneEvent = null;
    let nativeToolCalls = [];
    let streamError = null;

    // --- 1) Вызов LLM ------------------------------------------------
    if (useStream) {
      for await (const event of llm.completeStream({
        taskType: "agent",
        messages: currentMessages,
        userId,
        projectId,
        forceModel,
        temperature,
        tools,
      })) {
        if (event.type === "delta") {
          iterationText += event.delta;
          if (isJson === null) {
            buffer += event.delta;
            const trimmed = buffer.trim();
            if (trimmed.length > 0) {
              if (trimmed.startsWith("{")) {
                isJson = true; // потенциальный tool call — буферим
              } else {
                isJson = false;
                onEvent({ type: "delta", delta: buffer });
                buffer = "";
              }
            }
          } else if (isJson === false) {
            onEvent({ type: "delta", delta: event.delta });
          }
        } else if (event.type === "done") {
          doneEvent = event;
          nativeToolCalls = Array.isArray(event.toolCalls) ? event.toolCalls : [];
        } else if (event.type === "error") {
          streamError = event.error;
          break;
        }
      }
    } else {
      try {
        const r = await llm.complete({
          taskType: "agent",
          messages: currentMessages,
          userId,
          projectId,
          forceModel,
          temperature,
          tools,
        });
        iterationText = r.text || "";
        nativeToolCalls = Array.isArray(r.toolCalls) ? r.toolCalls : [];
        doneEvent = {
          type: "done",
          model: r.model,
          promptTokens: r.promptTokens || 0,
          outputTokens: r.outputTokens || 0,
          costRub: r.costRub || 0,
          tier: r.tier,
          usedFallback: r.usedFallback,
        };
      } catch (err) {
        trace.error("llm_call_failed: " + err.message);
        return { error: err.message, fullText, budget: budget.report(), trace: trace.toJSON(), iterations };
      }
    }

    if (streamError) {
      trace.error("llm_stream_error: " + streamError);
      return { error: streamError, fullText, budget: budget.report(), trace: trace.toJSON(), iterations };
    }

    // --- 2) Бюджет и трейс ------------------------------------------
    if (doneEvent) {
      const stepCheck = budget.addStep({
        promptTokens: doneEvent.promptTokens || 0,
        outputTokens: doneEvent.outputTokens || 0,
        costRub: doneEvent.costRub || 0,
      });
      trace.llmCall({
        model: doneEvent.model,
        promptTokens: doneEvent.promptTokens,
        outputTokens: doneEvent.outputTokens,
        costRub: doneEvent.costRub,
      });
      if (!stepCheck.ok) {
        trace.error("budget_exceeded: " + stepCheck.reason);
        onEvent({ type: "error", error: "Превышен бюджет: " + stepCheck.reason });
        return {
          error: "budget_exceeded: " + stepCheck.reason,
          fullText,
          budget: budget.report(),
          trace: trace.toJSON(),
          iterations,
        };
      }
    }

    // --- 3) Разбираем вызовы инструментов ---------------------------
    // Приоритет — нативные tool_calls; текстовый JSON — только fallback.
    let calls = normalizeNativeToolCalls(nativeToolCalls, iteration);
    if (calls.length === 0) {
      const legacy = parseLegacyToolCall(iterationText);
      if (legacy) calls = [{ id: null, name: legacy.tool, args: legacy.args || {}, native: false }];
    }

    // --- 4) Финальный ответ -----------------------------------------
    if (calls.length === 0) {
      if (isJson) {
        // Буфер был похож на JSON, но не tool call → flush клиенту.
        onEvent({ type: "delta", delta: iterationText });
      }
      fullText = iterationText;
      lastDoneEvent = doneEvent;
      break;
    }

    // --- 5) Выполняем инструменты -----------------------------------
    if (nativeToolCalls.length > 0) {
      // Формат ассистентского сообщения OpenAI/DeepSeek: контент + tool_calls.
      currentMessages.push({
        role: "assistant",
        content: iterationText || null,
        tool_calls: nativeToolCalls.map((tc) => ({
          id: tc.id,
          type: tc.type || "function",
          function: {
            name: (tc.function && tc.function.name) || "",
            arguments:
              typeof (tc.function && tc.function.arguments) === "string"
                ? tc.function.arguments
                : JSON.stringify((tc.function && tc.function.arguments) || {}),
          },
        })),
      });
    } else {
      currentMessages.push({ role: "assistant", content: iterationText });
    }

    const writtenPaths = [];
    const legacyResults = [];
    let loopDetected = null;

    for (const call of calls) {
      if (!call.name) {
        trace.error("tool_call_without_name");
        if (call.native) {
          currentMessages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({ ok: false, error: "Не указано имя инструмента" }),
          });
        }
        continue;
      }

      // Защита от циклов: тот же инструмент с теми же аргументами дважды.
      const dedupeKey = call.name + "\u0000" + stableStringify(call.args);
      if (!call.argsError && seenToolCalls.has(dedupeKey)) {
        loopDetected = call.name;
        stopReason = "loop_detected";
        trace.error("loop_detected: " + call.name);
        break;
      }
      if (!call.argsError) seenToolCalls.add(dedupeKey);

      onEvent({ type: "tool_call", tool: call.name, args: call.args });
      const toolStart = Date.now();
      let toolResult;
      if (call.argsError) {
        toolResult = { ok: false, error: call.argsError };
      } else {
        try {
          toolResult = await getRunTool()(call.name, call.args, { projectDir, projectId, userId });
        } catch (err) {
          // Исключение инструмента не должно срывать всю задачу.
          toolResult = { ok: false, error: String(err && err.message ? err.message : err).slice(0, 500) };
        }
      }
      trace.toolCall(call.name, call.args, toolResult, Date.now() - toolStart);

      if (toolResult && toolResult.ok && (call.name === "write_file" || call.name === "edit_file")) {
        const written = call.args && call.args.path;
        if (written) writtenPaths.push(written);
      }
      if (toolResult && toolResult.ok && call.name === "create_plan" && Array.isArray(call.args?.steps)) {
        trace.plan(call.args.steps);
      }

      if (call.native) {
        currentMessages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(toolResult),
        });
      } else {
        legacyResults.push({ tool: call.name, result: toolResult });
      }
    }

    if (loopDetected) {
      fullText =
        iterationText ||
        `Остановился: модель повторно вызывает «${loopDetected}» с теми же аргументами, прогресса нет.`;
      break;
    }

    // Проверки после записи — один раз на итерацию, после всех вызовов.
    let extraFeedback = "";
    if (strictValidation && writtenPaths.length > 0) {
      try {
        extraFeedback = await postWriteChecks({
          writtenPaths,
          projectDir,
          projectId,
          userId,
          llm,
          trace,
          onEvent,
        });
      } catch (err) {
        // Файл уже записан — падение проверок не должно превращать
        // выполненную задачу в 502.
        trace.error("post_write_checks_failed: " + err.message);
        extraFeedback = "";
      }
    }

    if (legacyResults.length > 0) {
      // Старый текстовый протокол: результат инструмента — отдельным
      // user-сообщением (tool-сообщения без tool_call_id модель не поймёт).
      const body = legacyResults
        .map((r) => `Результат инструмента ${r.tool}:\n${JSON.stringify(r.result, null, 2)}`)
        .join("\n\n");
      currentMessages.push({ role: "user", content: body + extraFeedback });
    } else if (extraFeedback.trim()) {
      // Нативные вызовы: результаты уже в role:"tool", обратную связь
      // проверок передаём отдельным сообщением.
      currentMessages.push({ role: "user", content: extraFeedback.trim() });
    }
    // continue — следующая итерация: модель увидит результаты и продолжит.
  }

  if (!fullText && stopReason === "loop_detected") {
    fullText = "Остановился: повторный вызов инструмента с теми же аргументами.";
  }
  if (!fullText && iterations >= iterationLimit) {
    fullText = `Не удалось завершить задачу за ${iterationLimit} шагов — остановился, чтобы не тратить бюджет.`;
    stopReason = stopReason || "max_iterations";
    trace.error("max_iterations: " + iterationLimit);
  }

  return {
    result: lastDoneEvent,
    fullText,
    budget: budget.report(),
    trace: trace.toJSON(),
    iterations,
    stopReason,
  };
}

module.exports = { runAgentLoop };
