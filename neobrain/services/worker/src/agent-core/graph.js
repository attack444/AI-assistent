// =============================================================================
//  Оркестратор автономного инженера (паттерн LangGraph): граф состояний
//  с циклом самопроверки и лимитом шагов.
//
//    generate → act(write) → verify → (ok? done : reflect → generate) ...
//
//  Каждый шаг эмитит событие в лог (стрим в UI). Возвращает список файлов и
//  накопленную стоимость в рублях.
// =============================================================================
const llm = require("./llm");
const { buildRepoMap } = require("./repomap");

const MAX_STEPS = Number(process.env.BUILD_MAX_STEPS || 3);

async function runBuild({ prompt, kind, runtime, emit }) {
  await emit("message", "user", { text: prompt });

  let files = [];
  let previousError = null;
  let costRub = 0;
  let lastVerify = null;

  for (let step = 1; step <= MAX_STEPS; step++) {
    // На повторных шагах даём модели компактную карту текущих файлов (Aider
    // repomap) вместо дампа всего кода — экономия токенов.
    const repomap = files.length ? buildRepoMap(files, { budgetTokens: 800, mentioned: prompt.split(/\s+/) }).map : null;

    // 1) generate (LLM)
    await emit("action", "agent", { action: "generate", step, repomap: repomap ? "есть" : null });
    const gen = await llm.generate({ prompt, kind, previousError, repomap });
    files = gen.files;
    costRub += gen.costRub;
    await emit("observation", "environment", {
      action: "generate",
      summary: gen.summary,
      files: files.map((f) => f.path),
      model: gen.model,
      costRub: gen.costRub,
    });

    // 2) act — записать файлы в воркспейс (песочница)
    await emit("action", "agent", { action: "write", files: files.map((f) => f.path) });
    const w = await runtime.writeFiles(files);
    await emit("observation", "environment", { action: "write", written: w.written });

    // 3) verify — headless-рендер + отлов ошибок консоли
    await emit("action", "agent", { action: "verify", step });
    const v = await runtime.verify("index.html");
    lastVerify = v;
    await emit("observation", "environment", {
      action: "verify",
      ok: v.ok,
      mode: v.mode,
      consoleErrors: v.consoleErrors,
    });

    if (v.ok) {
      await emit("done", "agent", { step, files: files.map((f) => f.path), costRub });
      return { ok: true, files, costRub, verify: v };
    }

    // 4) reflect — готовим контекст ошибки для следующей генерации
    previousError = (v.consoleErrors || []).join("\n") || "проверка не прошла";
    await emit("action", "agent", { action: "reflect", step, error: previousError });
  }

  await emit("error", "agent", { message: "исчерпан лимит шагов, не удалось получить рабочий артефакт" });
  return { ok: false, files, costRub, verify: lastVerify };
}

module.exports = { runBuild, MAX_STEPS };
