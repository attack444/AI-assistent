const fs = require("fs");
const os = require("os");
const path = require("path");

// Reviewer — отдельный LLM-вызов; в тестах подменяем, чтобы проверять
// механику цикла, а не содержимое отзыва.
jest.mock("../src/agentReviewer", () => ({
  reviewCode: jest.fn(async () => ({ ok: true, issues: [], model: "mock", costRub: 0 })),
}));

const { AgentBudget } = require("../src/agentBudget");
const { AgentTrace } = require("../src/agentTrace");
const { runAgentLoop } = require("../src/agentOrchestrator");
const { reviewCode } = require("../src/agentReviewer");

function makeMockLLM(responses) {
  let idx = 0;
  const seen = [];
  return {
    seen,
    complete: async (params) => {
      seen.push(params);
      const r = responses[idx++] || responses[responses.length - 1];
      if (r.error) throw new Error(r.error);
      return {
        text: r.text || "",
        toolCalls: r.toolCalls || [],
        model: "mock",
        promptTokens: 10,
        outputTokens: 5,
        costRub: 0.001,
      };
    },
    completeStream: async function* (params) {
      seen.push(params);
      const r = responses[idx++] || responses[responses.length - 1];
      for (const ch of (r.text || "").split("")) yield { type: "delta", delta: ch };
      yield {
        type: "done",
        model: "mock",
        promptTokens: 10,
        outputTokens: 5,
        costRub: 0.001,
        toolCalls: r.toolCalls || [],
      };
    },
  };
}

function makeBudget(maxSteps = 5) { return new AgentBudget({ maxSteps, maxCostRub: 1 }); }
function makeTrace() { return new AgentTrace({ userId: "u1" }); }
function tmpProject() { return fs.mkdtempSync(path.join(os.tmpdir(), "agent-orch-")); }

function nativeCall(name, args, id = "call_1") {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

describe("agentOrchestrator", () => {
  test("простой ответ без tool call (non-stream)", async () => {
    const llm = makeMockLLM([{ text: "Привет! Как дела?" }]);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Привет" }],
      budget: makeBudget(), trace: makeTrace(), useStream: false,
    });
    expect(r.fullText).toBe("Привет! Как дела?");
    expect(r.error).toBeUndefined();
    expect(r.budget.steps).toBe(1);
    expect(r.trace.events.length).toBeGreaterThanOrEqual(1);
    // Без проекта инструменты модели не навязываем: это обычный чат.
    expect(llm.seen[0].tools).toBeUndefined();
  });

  test("legacy JSON tool call → результат → финальный ответ", async () => {
    const llm = makeMockLLM([
      { text: '{"tool": "list_files", "args": {"path": "."}}' },
      { text: "Вот список файлов." },
    ]);
    const tmpDir = os.tmpdir();
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Покажи файлы" }],
      projectDir: tmpDir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false, // без verify, чтобы тест был быстрым
    });
    expect(r.fullText).toBe("Вот список файлов.");
    expect(r.budget.steps).toBe(2);
  });

  test("нативный tool call: файл реально создаётся, tools переданы модели", async () => {
    const dir = tmpProject();
    const aboutHtml = [
      "<!doctype html>",
      '<html lang="ru">',
      '<head><meta charset="utf-8"><title>О нас</title></head>',
      "<body><h1>О нас</h1><p>Текст</p></body>",
      "</html>",
    ].join("\n");
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("write_file", { path: "about.html", content: aboutHtml })] },
      { text: "Готово: создал about.html." },
    ]);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Создай about.html" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false,
    });

    expect(fs.readFileSync(path.join(dir, "about.html"), "utf8")).toContain("О нас");
    expect(r.fullText).toContain("about.html");
    expect(r.budget.steps).toBe(2);
    expect(r.stopReason).toBeNull();

    // Инструменты ушли в модель нативным массивом.
    expect(Array.isArray(llm.seen[0].tools)).toBe(true);
    expect(llm.seen[0].tools.map((t) => t.function.name)).toContain("write_file");
    // Второй вызов видит assistant.tool_calls и role:"tool" с результатом.
    const second = llm.seen[1].messages;
    const assistant = second.find((m) => m.role === "assistant" && m.tool_calls);
    expect(assistant.tool_calls[0].function.name).toBe("write_file");
    const toolMsg = second.find((m) => m.role === "tool");
    expect(toolMsg.tool_call_id).toBe("call_1");
    expect(JSON.parse(toolMsg.content).ok).toBe(true);
  });

  test("запись файла → событие patch (путь, размер, строки)", async () => {
    const dir = tmpProject();
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("write_file", { path: "note.txt", content: "one\ntwo\n" })] },
      { text: "Готово." },
    ]);
    const events = [];
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Создай note.txt" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      onEvent: (ev) => events.push(ev),
      strictValidation: false,
    });
    const patch = events.find((e) => e.type === "patch");
    expect(patch).toBeTruthy();
    expect(patch.path).toBe("note.txt");
    expect(patch.created).toBe(true);
    expect(patch.afterSize).toBe(8);
    expect(patch.afterLines).toBe(2);
    expect(patch.deltaLines).toBe(2);
    expect(r.trace.events.some((e) => e.type === "patch")).toBe(true);
  });

  test("нативный tool call в стриме: файл создаётся, событие tool_call уходит клиенту", async () => {
    const dir = tmpProject();
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("write_file", { path: "styles.css", content: "body{color:red}" })] },
      { text: "Готово." },
    ]);
    const events = [];
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Создай styles.css" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(),
      useStream: true,
      onEvent: (ev) => events.push(ev),
      strictValidation: false,
    });

    expect(fs.existsSync(path.join(dir, "styles.css"))).toBe(true);
    expect(r.fullText).toBe("Готово.");
    expect(events.filter((e) => e.type === "tool_call" && e.tool === "write_file").length).toBe(1);
    expect(Array.isArray(llm.seen[0].tools)).toBe(true);
  });

  test("повтор того же инструмента с теми же аргументами останавливает цикл", async () => {
    const dir = tmpProject();
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("list_files", { path: "." }, "call_1")] },
      { toolCalls: [nativeCall("list_files", { path: "." }, "call_2")] },
      { text: "не должны сюда дойти" },
    ]);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Покажи файлы дважды" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false,
    });
    expect(r.stopReason).toBe("loop_detected");
    expect(r.iterations).toBe(2);
    expect(r.fullText).toContain("list_files");
    expect(llm.seen.length).toBe(2);
  });

  test("повтор инструмента после другого вызова — не цикл", async () => {
    const dir = tmpProject();
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("list_files", { path: "." }, "call_1")] },
      { toolCalls: [nativeCall("write_file", { path: "x.md", content: "x" }, "call_2")] },
      { toolCalls: [nativeCall("list_files", { path: "." }, "call_3")] },
      { text: "Готово." },
    ]);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Посмотри, запиши, проверь" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false,
    });
    expect(r.stopReason).toBeNull();
    expect(r.iterations).toBe(4);
    expect(r.fullText).toBe("Готово.");
    expect(fs.existsSync(path.join(dir, "x.md"))).toBe(true);
  });

  test("python-файл: веб-проверки пропускаются, reviewer — один раз на файл", async () => {
    const dir = tmpProject();
    reviewCode.mockClear();
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("write_file", { path: "script.py", content: "print(1)\n" }, "c1")] },
      { toolCalls: [nativeCall("write_file", { path: "script.py", content: "print(2)\n" }, "c2")] },
      { text: "Готово." },
    ]);
    const events = [];
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Создай скрипт" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      onEvent: (ev) => events.push(ev),
    });

    expect(r.stopReason).toBeNull();
    expect(r.fullText).toBe("Готово.");
    const toolEvents = events.filter((e) => e.type === "tool_call").map((e) => e.tool);
    expect(toolEvents).not.toContain("verify_code");
    expect(toolEvents).not.toContain("test_site");
    // Две записи одного файла — но отзыв ровно один (иначе цикл не сходится).
    expect(reviewCode).toHaveBeenCalledTimes(1);
  });

  test("5 ходов без записи → модели напоминают вернуться к делу", async () => {
    const dir = tmpProject();
    const responses = ["a", "b", "c", "d", "e"].map((p, i) => ({
      toolCalls: [nativeCall("list_files", { path: p }, "call_" + i)],
    }));
    responses.push({ text: "Готово." });
    const llm = makeMockLLM(responses);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Сделай что-нибудь" }],
      projectDir: dir,
      budget: makeBudget(10), trace: makeTrace(), useStream: false,
      strictValidation: false,
    });
    expect(r.iterations).toBe(6);
    expect(r.fullText).toBe("Готово.");
    const nudge = llm.seen[5].messages.find(
      (m) => m.role === "user" && String(m.content).includes("Хватит исследования")
    );
    expect(nudge).toBeTruthy();
  });

  test("лимит итераций завершает задачу понятным сообщением", async () => {
    const dir = tmpProject();
    const responses = [];
    for (let i = 0; i < 5; i++) {
      responses.push({ toolCalls: [nativeCall("write_file", { path: `f${i}.md`, content: "x" }, "c" + i)] });
    }
    const llm = makeMockLLM(responses);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Пиши файлы" }],
      projectDir: dir,
      budget: makeBudget(10), trace: makeTrace(), useStream: false,
      strictValidation: false,
      maxIterations: 2,
    });
    expect(r.iterations).toBe(2);
    expect(r.stopReason).toBe("max_iterations");
    expect(r.fullText).toContain("2 шагов");
    expect(llm.seen.length).toBe(2);
  });

  test("события delta идут в onEvent", async () => {
    const llm = makeMockLLM([{ text: "Hello world" }]);
    const events = [];
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "Say hello" }],
      budget: makeBudget(), trace: makeTrace(),
      useStream: true,
      onEvent: (ev) => events.push(ev.type),
    });
    expect(r.fullText).toBe("Hello world");
    expect(events).toContain("delta");
  });

  test("бюджет прерывает цикл", async () => {
    const llm = makeMockLLM([{ text: '{"tool": "list_files", "args": {"path": "."}}' }]);
    const tmpDir = os.tmpdir();
    const budget = new AgentBudget({ maxSteps: 1, maxCostRub: 1 });
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "x" }],
      projectDir: tmpDir,
      budget, trace: makeTrace(), useStream: false,
      strictValidation: false,
    });
    expect(r.error).toMatch(/budget_exceeded/);
  });

  test("ошибка LLM → возвращает error", async () => {
    const llm = { complete: async () => { throw new Error("network fail"); } };
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "x" }],
      budget: makeBudget(), trace: makeTrace(), useStream: false,
    });
    expect(r.error).toMatch(/network fail/);
  });

  test("отмена до первого LLM-вызова не тратит модель", async () => {
    const llm = makeMockLLM([{ text: "не должно вызваться" }]);
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "x" }],
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      shouldStop: async () => true,
    });
    expect(r.cancelled).toBe(true);
    expect(r.stopReason).toBe("cancelled");
    expect(llm.seen.length).toBe(0);
  });

  test("отмена между tool calls не выполняет следующий инструмент", async () => {
    const dir = tmpProject();
    const llm = makeMockLLM([
      {
        toolCalls: [
          nativeCall("write_file", { path: "should-not-exist.txt", content: "x" }, "call_1"),
        ],
      },
      { text: "готово" },
    ]);
    let checks = 0;
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "запиши файл" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false,
      // 1-я проверка — в начале итерации (false), 2-я — перед tool call (true).
      shouldStop: async () => ++checks > 1,
    });
    expect(r.cancelled).toBe(true);
    expect(llm.seen.length).toBe(1);
    expect(fs.existsSync(path.join(dir, "should-not-exist.txt"))).toBe(false);
  });

  test("allowedTools ограничивает и схемы, и исполнение", async () => {
    const dir = tmpProject();
    const llm = makeMockLLM([
      { toolCalls: [nativeCall("write_file", { path: "blocked.txt", content: "x" }, "call_1")] },
      { text: "готово" },
    ]);
    const events = [];
    const r = await runAgentLoop({
      llm, messages: [{ role: "user", content: "пиши" }],
      projectDir: dir,
      budget: makeBudget(), trace: makeTrace(), useStream: false,
      strictValidation: false,
      allowedTools: ["read_file"],
      onEvent: (ev) => events.push(ev),
    });
    // Роль reviewer: write_file даже не показывается модели.
    const names = llm.seen[0].tools.map((t) => t.function.name);
    expect(names).toEqual(["read_file"]);
    // И если модель вызвала его текстом — исполнение запрещено.
    expect(fs.existsSync(path.join(dir, "blocked.txt"))).toBe(false);
    const toolEvent = events.find((e) => e.type === "tool" && e.tool === "write_file");
    expect(toolEvent).toBeTruthy();
    expect(toolEvent.ok).toBe(false);
  });
});
