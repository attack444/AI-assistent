// Безопасность инструментов агента: symlink-выход за проект, опции grep,
// выключенный run_command. Тесты не требуют БД/Redis.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runTool } = require("../src/agentTools");

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe("agentTools security", () => {
  test("read_file не читает файл через symlink за пределы проекта", async () => {
    const project = tmpDir("agent-sec-proj-");
    const outside = tmpDir("agent-sec-out-");
    fs.writeFileSync(path.join(outside, "secret.txt"), "TOP SECRET");
    let linkOk = true;
    try {
      fs.symlinkSync(outside, path.join(project, "link"), "dir");
    } catch (e) {
      linkOk = false; // Windows без прав на symlink — проверка не применима
    }
    if (!linkOk) return;

    const r = await runTool("read_file", { path: "link/secret.txt" }, project);
    expect(r.ok).toBe(false);
    expect(String(r.error || "")).toMatch(/symlink|предел/i);
  });

  test("write_file не пишет через symlink за пределы проекта", async () => {
    const project = tmpDir("agent-sec-proj2-");
    const outside = tmpDir("agent-sec-out2-");
    let linkOk = true;
    try {
      fs.symlinkSync(outside, path.join(project, "link"), "dir");
    } catch (e) {
      linkOk = false;
    }
    if (!linkOk) return;

    const r = await runTool("write_file", { path: "link/pwn.txt", content: "x" }, project);
    expect(r.ok).toBe(false);
    expect(fs.existsSync(path.join(outside, "pwn.txt"))).toBe(false);
  });

  test("write_file не трогает .git (RCE через .git/config)", async () => {
    const project = tmpDir("agent-sec-git-");
    const r = await runTool("write_file", { path: ".git/config", content: "[core]\n\tfsmonitor = calc.exe\n" }, project);
    expect(r.ok).toBe(false);
    expect(String(r.error || "")).toMatch(/\.git/i);
    expect(fs.existsSync(path.join(project, ".git", "config"))).toBe(false);
  });

  test("deploy_site и publish_site отключены в продукте без хостинга", async () => {
    for (const name of ["deploy_site", "publish_site"]) {
      const r = await runTool(name, {}, { projectDir: tmpDir("agent-no-deploy-"), projectId: "p", userId: "u" });
      expect(r.ok).toBe(false);
      expect(String(r.error || "")).toMatch(/не поддерживаются/i);
    }
  });

  test("search_files: query, начинающийся с дефиса, не трактуется как опция grep", async () => {
    // На Windows (локальная разработка) grep обычно нет — тест имеет смысл
    // только там, где он есть (CI/прод-контейнер Alpine).
    try {
      require("child_process").execFileSync("grep", ["--version"], { stdio: "ignore" });
    } catch (e) {
      return;
    }
    const project = tmpDir("agent-sec-grep-");
    fs.writeFileSync(path.join(project, "a.txt"), "line with --include=secret token\n");
    const r = await runTool("search_files", { query: "--include=secret" }, project);
    expect(r.ok).toBe(true);
    expect(String(r.results || "")).toContain("a.txt");
  });

  test("run_command без проекта → понятная ошибка (не spawn в web)", async () => {
    const project = tmpDir("agent-sec-cmd-");
    const r = await runTool("run_command", { command: "ls" }, project);
    expect(r.ok).toBe(false);
    expect(String(r.error || "")).toContain("проекта");
  });

  test("DISABLE_RUN_COMMAND=1 — аварийный выключатель", async () => {
    const prev = process.env.DISABLE_RUN_COMMAND;
    process.env.DISABLE_RUN_COMMAND = "1";
    try {
      const project = tmpDir("agent-sec-cmd-off-");
      const r = await runTool("run_command", { command: "ls" }, project);
      expect(r.ok).toBe(false);
      expect(String(r.error || "")).toContain("отключено");
    } finally {
      if (prev === undefined) delete process.env.DISABLE_RUN_COMMAND;
      else process.env.DISABLE_RUN_COMMAND = prev;
    }
  });

  test("write_file не принимает файл больше 2 МБ", async () => {
    const project = tmpDir("agent-sec-big-");
    const r = await runTool("write_file", { path: "big.txt", content: "x".repeat(2 * 1024 * 1024 + 1) }, project);
    expect(r.ok).toBe(false);
    expect(String(r.error || "")).toMatch(/больше|МБ/i);
    expect(fs.existsSync(path.join(project, "big.txt"))).toBe(false);
  });

  test("read_file не читает файл больше 512 КБ", async () => {
    const project = tmpDir("agent-sec-read-");
    fs.writeFileSync(path.join(project, "huge.txt"), "x".repeat(512 * 1024 + 1));
    const r = await runTool("read_file", { path: "huge.txt" }, project);
    expect(r.ok).toBe(false);
    expect(String(r.error || "")).toMatch(/больше|КБ/i);
  });
});
