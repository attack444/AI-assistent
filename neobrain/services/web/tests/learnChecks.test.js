// Unit-тесты авто-проверок NeoBrain Learn.
//
// ВАЖНО (2026-10-31): принудительно выключаем Docker-путь проверки Python.
// На GitHub-раннере docker есть, но запуск python-контейнера там не
// гарантирован — тест python_stdout падал и блокировал ВЕСЬ деплой (job test
// красный → job deploy не стартовал). Локальный python3 с пустым окружением
// детерминирован и проверяет ту же логику.
process.env.LEARN_CHECK_DOCKER = "0";
const { runChecks } = require("../src/learnChecks");

describe("learnChecks", () => {
  test("file_contains проходит при совпадении", async () => {
    const r = await runChecks(
      [{ type: "file_contains", path: "index.html", value: "<h1" }],
      [{ path: "index.html", content: "<h1>Hi</h1>" }]
    );
    expect(r.passed).toBe(true);
    expect(r.results[0].ok).toBe(true);
  });

  test("file_contains падает без фрагмента", async () => {
    const r = await runChecks(
      [{ type: "file_contains", path: "a.js", value: "foo" }],
      [{ path: "a.js", content: "bar" }]
    );
    expect(r.passed).toBe(false);
  });

  test("file_exists", async () => {
    const r = await runChecks([{ type: "file_exists", path: "style.css" }], [{ path: "style.css", content: "" }]);
    expect(r.passed).toBe(true);
  });

  test("file_matches regex", async () => {
    const r = await runChecks(
      [{ type: "file_matches", path: "main.js", pattern: "addEventListener" }],
      [{ path: "main.js", content: "btn.addEventListener('click', fn);" }]
    );
    expect(r.passed).toBe(true);
  });

  test("python_stdout через изолированный runner", async () => {
    const r = await runChecks(
      [{ type: "python_stdout", path: "main.py", value: "42" }],
      [{ path: "main.py", content: "print(42)" }],
      { pythonRunner: async () => ({ status: 0, stdout: "42\n", stderr: "" }) }
    );
    expect(r.passed).toBe(true);
  });

  test("python_stdout: при недоступном runner нет локального fallback", async () => {
    const r = await runChecks(
      [{ type: "python_stdout", path: "main.py", value: "42" }],
      [{ path: "main.py", content: "print(42)" }]
    );
    expect(r.passed).toBe(false);
    expect(r.results[0].message).toMatch(/песочниц|Python/i);
  });

  test("python_stdout: таймаут runner даёт ошибку", async () => {
    const r = await runChecks(
      [{ type: "python_stdout", path: "main.py", value: "x" }],
      [{ path: "main.py", content: "while True:\n    pass" }],
      { pythonRunner: async () => ({ error: { code: "ETIMEDOUT" }, status: null, stdout: "", stderr: "" }) }
    );
    expect(r.passed).toBe(false);
  });
});
