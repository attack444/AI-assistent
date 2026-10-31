const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  snapshotProject,
  diffProjectSnapshots,
  instructionExpectsChanges,
  evaluateFileChanges,
  readFileInfo,
  buildPatchEvent,
} = require("../src/agentChanges");

function tmpProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-changes-"));
  return dir;
}

describe("agentChanges", () => {
  test("снимок и diff: добавление, изменение, удаление", async () => {
    const dir = tmpProject();
    fs.writeFileSync(path.join(dir, "a.txt"), "one");
    fs.writeFileSync(path.join(dir, "b.txt"), "two");
    const before = await snapshotProject(dir);

    fs.writeFileSync(path.join(dir, "a.txt"), "one-changed");
    fs.writeFileSync(path.join(dir, "c.txt"), "three");
    fs.unlinkSync(path.join(dir, "b.txt"));
    const after = await snapshotProject(dir);

    const diff = diffProjectSnapshots(before, after);
    expect(diff.changed).toBe(true);
    expect(diff.modified).toEqual(["a.txt"]);
    expect(diff.added).toEqual(["c.txt"]);
    expect(diff.removed).toEqual(["b.txt"]);
    expect(diff.changedFiles.sort()).toEqual(["a.txt", "b.txt", "c.txt"]);
  });

  test("перезапись теми же байтами — не изменение", async () => {
    const dir = tmpProject();
    fs.writeFileSync(path.join(dir, "a.txt"), "same");
    const before = await snapshotProject(dir);
    fs.writeFileSync(path.join(dir, "a.txt"), "same");
    const after = await snapshotProject(dir);
    const diff = diffProjectSnapshots(before, after);
    expect(diff.changed).toBe(false);
    expect(diff.changedFiles).toEqual([]);
  });

  test(".git, node_modules и служебные каталоги не считаются", async () => {
    const dir = tmpProject();
    fs.mkdirSync(path.join(dir, ".git"));
    fs.writeFileSync(path.join(dir, ".git", "HEAD"), "ref");
    fs.mkdirSync(path.join(dir, "node_modules"));
    fs.writeFileSync(path.join(dir, "node_modules", "x.js"), "x");
    fs.mkdirSync(path.join(dir, "__pycache__"));
    fs.writeFileSync(path.join(dir, "__pycache__", "x.pyc"), "x");
    const snap = await snapshotProject(dir);
    expect([...snap.keys()]).toEqual([]);
  });

  test("вложенные каталоги и нормализация путей", async () => {
    const dir = tmpProject();
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "src", "app.js"), "x");
    const snap = await snapshotProject(dir);
    expect([...snap.keys()]).toEqual(["src/app.js"]);
  });

  test("эвристика: задачи с файлами требуют изменений", () => {
    expect(instructionExpectsChanges("Создай файл about.html: простую страницу.")).toBe(true);
    expect(instructionExpectsChanges("Создай README.md с описанием проекта.")).toBe(true);
    expect(instructionExpectsChanges("Исправь заголовок h1 на «Мой проект».")).toBe(true);
    expect(instructionExpectsChanges("Добавь в index.html форму обратной связи.")).toBe(true);
    expect(instructionExpectsChanges("Напиши функцию sum(a, b).")).toBe(true);
    expect(instructionExpectsChanges("Создай файл, но не создавай его — просто перечисли шаги.")).toBe(true);
    expect(instructionExpectsChanges("Fix the typo in index.html")).toBe(true);
  });

  test("эвристика: вопросы и объяснения не требуют изменений", () => {
    expect(instructionExpectsChanges("Что такое HTTP?")).toBe(false);
    expect(instructionExpectsChanges("Как переименовать файлы в папке?")).toBe(false);
    expect(instructionExpectsChanges("Объясни, как переименовать файлы")).toBe(false);
    expect(instructionExpectsChanges("Напиши, что такое HTTP")).toBe(false);
    expect(instructionExpectsChanges("Проверь проект и скажи, всё ли ок")).toBe(false);
    expect(instructionExpectsChanges("")).toBe(false);
  });

  test("задача с файлом, но без изменений → incomplete + понятный текст", async () => {
    const dir = tmpProject();
    const before = await snapshotProject(dir);
    const r = await evaluateFileChanges({
      projectDir: dir,
      beforeSnapshot: before,
      instruction: "Создай файл about.html",
      loopResult: { trace: { events: [] }, stopReason: null },
    });
    expect(r.applies).toBe(true);
    expect(r.incomplete).toBe(true);
    expect(r.notice).toContain("Задача не завершена");
    expect(r.notice).toContain("Файлы проекта не изменились");
  });

  test("файл реально создан → incomplete=false и он в changedFiles", async () => {
    const dir = tmpProject();
    const before = await snapshotProject(dir);
    fs.writeFileSync(path.join(dir, "about.html"), "<html></html>");
    const r = await evaluateFileChanges({
      projectDir: dir,
      beforeSnapshot: before,
      instruction: "Создай файл about.html",
      loopResult: { trace: { events: [] }, stopReason: null },
    });
    expect(r.incomplete).toBe(false);
    expect(r.notice).toBe("");
    expect(r.changes.changedFiles).toEqual(["about.html"]);
  });

  test("вопрос без изменений не считается провалом", async () => {
    const dir = tmpProject();
    const before = await snapshotProject(dir);
    const r = await evaluateFileChanges({
      projectDir: dir,
      beforeSnapshot: before,
      instruction: "Что такое HTTP?",
      loopResult: { trace: { events: [] }, stopReason: null },
    });
    expect(r.incomplete).toBe(false);
    expect(r.notice).toBe("");
  });

  test("агент писал, но содержимое не изменилось → incomplete с причиной", async () => {
    const dir = tmpProject();
    fs.writeFileSync(path.join(dir, "a.txt"), "same");
    const before = await snapshotProject(dir);
    const r = await evaluateFileChanges({
      projectDir: dir,
      beforeSnapshot: before,
      instruction: "Обнови a.txt",
      loopResult: {
        trace: { events: [{ type: "tool_call", tool: "write_file", ok: true }] },
        stopReason: null,
      },
    });
    expect(r.incomplete).toBe(true);
    expect(r.notice).toContain("записи не изменили содержимое файлов");
  });

  test("readFileInfo + buildPatchEvent: создание и правка", async () => {
    const dir = tmpProject();
    const missing = await readFileInfo(dir, "note.txt");
    expect(missing.exists).toBe(false);

    fs.writeFileSync(path.join(dir, "note.txt"), "one\ntwo\n");
    const createdInfo = await readFileInfo(dir, "note.txt");
    expect(createdInfo.exists).toBe(true);
    expect(createdInfo.lines).toBe(2);

    const created = buildPatchEvent("note.txt", missing, createdInfo);
    expect(created.type).toBe("patch");
    expect(created.created).toBe(true);
    expect(created.beforeSize).toBe(0);
    expect(created.afterLines).toBe(2);
    expect(created.deltaLines).toBe(2);

    fs.writeFileSync(path.join(dir, "note.txt"), "one\ntwo\nthree\n");
    const editedInfo = await readFileInfo(dir, "note.txt");
    const edited = buildPatchEvent("note.txt", createdInfo, editedInfo);
    expect(edited.created).toBe(false);
    expect(edited.deltaLines).toBe(1);
    expect(edited.sizeDelta).toBeGreaterThan(0);
  });

  test("readFileInfo не выходит за пределы проекта", async () => {
    const dir = tmpProject();
    const r = await readFileInfo(dir, "../outside.txt");
    expect(r.exists).toBe(false);
  });
});
