// Unit-тесты авто-проверок NeoBrain Learn.
const { runChecks } = require("../src/learnChecks");

describe("learnChecks", () => {
  test("file_contains проходит при совпадении", () => {
    const r = runChecks(
      [{ type: "file_contains", path: "index.html", value: "<h1" }],
      [{ path: "index.html", content: "<h1>Hi</h1>" }]
    );
    expect(r.passed).toBe(true);
    expect(r.results[0].ok).toBe(true);
  });

  test("file_contains падает без фрагмента", () => {
    const r = runChecks(
      [{ type: "file_contains", path: "a.js", value: "foo" }],
      [{ path: "a.js", content: "bar" }]
    );
    expect(r.passed).toBe(false);
  });

  test("file_exists", () => {
    const r = runChecks([{ type: "file_exists", path: "style.css" }], [{ path: "style.css", content: "" }]);
    expect(r.passed).toBe(true);
  });

  test("file_matches regex", () => {
    const r = runChecks(
      [{ type: "file_matches", path: "main.js", pattern: "addEventListener" }],
      [{ path: "main.js", content: "btn.addEventListener('click', fn);" }]
    );
    expect(r.passed).toBe(true);
  });

  test("python_stdout (если python3 доступен)", () => {
    const { spawnSync } = require("child_process");
    const py = spawnSync("python3", ["--version"]);
    if (py.status !== 0) return;

    const r = runChecks(
      [{ type: "python_stdout", path: "main.py", value: "42" }],
      [{ path: "main.py", content: "print(42)" }]
    );
    expect(r.passed).toBe(true);
  });
});
