// =============================================================================
//  Orchestrator: единый цикл агента (план → tool calls → verify → ответ).
//
//  Работает в двух режимах:
//    useStream=true  — через llm.completeStream, отправляет delta/event клиенту.
//    useStream=false — через llm.complete, блокирующий вызов.
//
//  Строгий цикл: после write_file/edit_file автоматически:
//    1. test_site (JSDOM, JS-синтаксис)
//    2. verify_code (ESLint + html-validate + code_validator)
//  Если ошибки — возвращаются модели в feedback, попытка повторяется.
//
//  Бюджет: maxSteps / maxCostRub / maxDurationMs → прерывание.
//  Трейс: все шаги (llm_call, tool_call, verify, error) → AgentTrace.
// =============================================================================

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
 * @param {number} [opts.maxAttempts=3]
 * @param {boolean} [opts.strictValidation=true]
 * @returns {Promise<{result, fullText, budget, trace, error}>}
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
  maxAttempts = 3,
  strictValidation = true,
}) {
  let currentMessages = [...messages];
  let fullText = "";
  let lastDoneEvent = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let iterationText = "";
    let buffer = "";
    let isJson = null;
    let doneEvent = null;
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
        });
        iterationText = r.text || "";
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
        return { error: err.message, fullText, budget: budget.report(), trace: trace.toJSON() };
      }
    }

    if (streamError) {
      trace.error("llm_stream_error: " + streamError);
      return { error: streamError, fullText, budget: budget.report(), trace: trace.toJSON() };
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
        };
      }
    }

    // --- 3) Парсим tool call ----------------------------------------
    let toolCall = null;
    try {
      const cleaned = iterationText.trim().replace(/^```(json)?\n?/, "").replace(/\n?```$/, "");
      const parsed = JSON.parse(cleaned);
      if (parsed.tool && parsed.args) toolCall = parsed;
    } catch {
      /* это не JSON — финальный ответ */
    }

    // --- 4) Выполняем инструмент ------------------------------------
    if (toolCall) {
      onEvent({ type: "tool_call", tool: toolCall.tool, args: toolCall.args });
      const toolStart = Date.now();
      const toolResult = await getRunTool()(toolCall.tool, toolCall.args, { projectDir, projectId, userId });
      trace.toolCall(toolCall.tool, toolCall.args, toolResult, Date.now() - toolStart);

      let extraFeedback = "";
      if (strictValidation && (toolCall.tool === "write_file" || toolCall.tool === "edit_file")) {
        onEvent({ type: "tool_call", tool: "verify_code", args: {} });
        const testRes = await getRunTool()("test_site", { html_file: "index.html" }, projectDir);
        const verifyRes = await getRunTool()("verify_code", {}, projectDir);
        const verifyOk = testRes.ok && verifyRes.ok;
        trace.verify({
          ok: verifyOk,
          errors: [
            ...(testRes.errors || (testRes.error ? [testRes.error] : [])),
            ...(verifyRes.errors || []).map((e) => `${e.file}:${e.line} [${e.rule}] ${e.message}`),
          ].filter(Boolean).slice(0, 5),
        });
        if (!verifyOk) {
          const errs = [
            ...(testRes.errors || (testRes.error ? [testRes.error] : [])),
            ...(verifyRes.errors || []).map((e) => `${e.file}:${e.line} [${e.rule}] ${e.message}`),
          ].filter(Boolean).slice(0, 5);
          extraFeedback = `\n\n[СИСТЕМА] ⚠️ Найдены ошибки (test_site + verify_code):\n- ${errs.join("\n- ")}\nТы ОБЯЗАН исправить их.`;
        } else {
          extraFeedback = `\n\n[СИСТЕМА] ✅ Код прошёл проверки (test_site + ESLint + html-validate).`;
        }

        // Визуальная проверка: скриншоты + переполнение/битые картинки/ошибки.
        if (projectId && userId) {
          onEvent({ type: "tool_call", tool: "visual_check", args: {} });
          const visual = await getRunTool()("visual_check", {}, { projectDir, projectId, userId });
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

        // Sub-agent Reviewer (Phase 4.4): запускаем для КОДА независимо от
        // verify_code. Причина:
        //  - verify_code (ESLint+html-validate) проверяет синтаксис/структуру
        //  - reviewer ищет ЛОГИЧЕСКИЕ и БЕЗОПАСНОСТНЫЕ проблемы, которые
        //    ESLint не видит (null checks, race conditions, injection)
        //  - особенно нужен, когда verify_code УПАЛ: агент мог написать код,
        //    который парсится, но содержит баг
        // Для HTML/CSS/MD reviewer бессмысленен — пропускаем.
        const writtenPath = (toolCall.args && toolCall.args.path) || "file";
        const isReviewableCode = /\.(js|jsx|mjs|cjs|ts|tsx|py|go|rb|php)$/i.test(writtenPath);
        if (isReviewableCode) {
          let reviewContent = "";
          try {
            const fsProm = require("fs/promises");
            const pathMod = require("path");
            reviewContent = await fsProm.readFile(pathMod.join(projectDir, writtenPath), "utf8");
          } catch (e) {
            /* файл не прочитать — пропускаем reviewer */
          }
          if (reviewContent) {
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
            console.log("[reviewer] result: ok=" + reviewRes.ok + " issues=" + ((reviewRes.issues || []).length) + " model=" + (reviewRes.model || "?") + " cost=" + (reviewRes.costRub || 0));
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
        }
      }

      currentMessages.push({ role: "assistant", content: iterationText });
      currentMessages.push({
        role: "user",
        content: `Результат инструмента ${toolCall.tool}:\n${JSON.stringify(toolResult, null, 2)}${extraFeedback}`,
      });

      // Если проверка упала — даём ещё одну попытку (не считаем как попытку).
      if (extraFeedback.includes("⚠️") && attempt > 0) attempt--;
      continue;
    }

    // --- 5) Финальный ответ -----------------------------------------
    if (isJson) {
      // Буфер был похож на JSON, но не tool call → flush клиенту.
      onEvent({ type: "delta", delta: iterationText });
    }
    fullText = iterationText;
    lastDoneEvent = doneEvent;
    break;
  }

  return {
    result: lastDoneEvent,
    fullText,
    budget: budget.report(),
    trace: trace.toJSON(),
  };
}

module.exports = { runAgentLoop };
