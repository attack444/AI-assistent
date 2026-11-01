// Фаза 2.2: git-часть diff/revert (без БД). Проверяет то, на чём держится
// API /diff и /revert: lastAgentChange, diffFrom, revertLast.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const git = require("../src/utils/git");

let gitAvailable = true;
try {
  execFileSync("git", ["--version"], { stdio: "ignore" });
} catch {
  gitAvailable = false;
}

(gitAvailable ? describe : describe.skip)("git diff/revert", () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-git-"));
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["config", "user.email", "test@neobrain.local"], { cwd: dir });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function commit(message) {
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", message], { cwd: dir });
  }

  test("diff последней задачи агента и revert возвращает файл", async () => {
    const file = path.join(dir, "index.html");
    fs.writeFileSync(file, "<h1>v1</h1>\n");
    commit("Initial commit");
    fs.writeFileSync(file, "<h1>v2</h1>\n");
    commit("Agent: измени заголовок");

    const info = await git.lastAgentChange(dir);
    expect(info.from).toBeTruthy();
    expect(info.to).toBeTruthy();
    expect(info.subject).toContain("Agent:");
    expect(info.files).toContain("index.html");
    expect(info.diff).toContain("+<h1>v2</h1>");

    const reverted = await git.revertLast(dir);
    expect(reverted.reverted).toBe(info.to);
    // Windows git может отдать CRLF (core.autocrlf) — сравниваем без него.
    expect(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")).toBe("<h1>v1</h1>\n");

    const after = await git.lastAgentChange(dir);
    expect(after.diff).toBe("");
  });

  test("revert не трогает последний не-Agent коммит", async () => {
    fs.writeFileSync(path.join(dir, "index.html"), "<h1>v1</h1>\n");
    commit("Initial commit");
    await expect(git.revertLast(dir)).rejects.toThrow(/не агентом/);
  });

  test("diffFrom проверяет хеш и существование версии", async () => {
    fs.writeFileSync(path.join(dir, "index.html"), "<h1>v1</h1>\n");
    commit("Initial commit");
    const head = await git.headSha(dir);

    await expect(git.diffFrom(dir, "../../etc")).rejects.toThrow(/хеш/);
    await expect(git.diffFrom(dir, "deadbeef")).rejects.toThrow(/не найдена/);

    const info = await git.diffFrom(dir, head);
    expect(info.diff).toBe("");
  });
});
