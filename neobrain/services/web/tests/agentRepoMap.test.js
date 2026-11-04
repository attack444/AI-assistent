// Repo map: релевантные файлы/символы вместо полного 70-КБ снимка.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { buildRepoMap, tokenize, MAX_MAP_CHARS } = require("../src/agentRepoMap");

function tmpProject() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "repo-map-"));
}

describe("agentRepoMap", () => {
  test("токенизация отбрасывает короткие/служебные слова", () => {
    const t = tokenize("Исправь кнопку в app.js и the CSS");
    expect(t).toContain("исправь");
    expect(t).toContain("app.js");
    expect(t).not.toContain("the");
  });

  test("релевантный файл попадает в ключевые, символы видны", async () => {
    const dir = tmpProject();
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), "<h1>Главная</h1>");
    fs.writeFileSync(path.join(dir, "src", "app.js"), "// app\nexport function doWork() {\n  return 1;\n}\n");
    fs.writeFileSync(path.join(dir, "styles.css"), ".btn { color: red; }");
    fs.mkdirSync(path.join(dir, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(dir, "node_modules", "x.js"), "module.exports = 1");

    const map = await buildRepoMap(dir, "исправь кнопку в app.js");
    expect(map).toContain("src/app.js");
    expect(map).toContain("doWork@2");
    expect(map).toContain("КЛЮЧЕВЫЕ ФАЙЛЫ");
    expect(map).not.toContain("node_modules");
    expect(map.length).toBeLessThanOrEqual(MAX_MAP_CHARS);
  });

  test("без инструкции в ключевые попадает index.html", async () => {
    const dir = tmpProject();
    fs.writeFileSync(path.join(dir, "index.html"), "<h1>Главная</h1>");
    fs.writeFileSync(path.join(dir, "readme.md"), "# Проект");
    const map = await buildRepoMap(dir, "");
    expect(map).toContain("index.html");
    expect(map).toContain("КЛЮЧЕВЫЕ ФАЙЛЫ");
  });

  test("пустой/битый каталог не роняет задачу", async () => {
    expect(await buildRepoMap("", "x")).toBe("");
    const map = await buildRepoMap(path.join(os.tmpdir(), "does-not-exist-" + Date.now()), "x");
    expect(typeof map).toBe("string");
  });
});
