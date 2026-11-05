jest.mock("../src/db", () => ({
  project: { findFirst: jest.fn(), update: jest.fn() },
}));
jest.mock("../src/queue", () => ({ addJob: jest.fn() }));
jest.mock("../src/llm", () => ({ complete: jest.fn() }));
jest.mock("../src/code_validator", () => ({ validateCode: jest.fn() }));
jest.mock("../src/utils/git", () => ({ ensureGitRepo: jest.fn(() => Promise.resolve()) }));
jest.mock("../src/config", () => {
  const os = require("os");
  const path = require("path");
  return { sitesRoot: path.join(os.tmpdir(), "nb-sitegen-test") };
});

const fs = require("fs/promises");
const path = require("path");
const prisma = require("../src/db");
const queue = require("../src/queue");
const llm = require("../src/llm");
const codeValidator = require("../src/code_validator");
const c = require("../src/controllers/siteGeneratorController");
const { __test } = c;

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}) => ({
  body, params, user: { id: "u1" }, projectOwnerId: "u1",
});

beforeEach(async () => {
  jest.clearAllMocks();
  prisma.project.findFirst.mockResolvedValue({ id: "p1", name: "Old" });
  prisma.project.update.mockResolvedValue({});
  queue.addJob.mockResolvedValue("task1");
  llm.complete.mockResolvedValue({ text: "", model: "m", costRub: 0 });
  codeValidator.validateCode.mockReturnValue({ ok: true });
  await fs.rm(path.join(require("os").tmpdir(), "nb-sitegen-test", "p1"), { recursive: true, force: true });
});

test("validateAndCollectFiles accepts a minimal site", () => {
  const files = __test.validateAndCollectFiles({ "index.html": "<html><body>x</body></html>" });
  expect(files).toEqual([{ rel: "index.html", content: "<html><body>x</body></html>" }]);
});

test("validateAndCollectFiles rejects traversal, bad extension, no index and empty", () => {
  expect(() => __test.validateAndCollectFiles({ "../x.html": "x" })).toThrow(/путь/);
  expect(() => __test.validateAndCollectFiles({ "index.html": "x", "a.exe": "x" })).toThrow(/расширение/);
  expect(() => __test.validateAndCollectFiles({ "style.css": "x" })).toThrow(/index\.html/);
  expect(() => __test.validateAndCollectFiles({})).toThrow(/не вернула файлы/);
});

test("extractJson handles plain, fenced and embedded JSON", () => {
  expect(__test.extractJson('{"a":1}')).toEqual({ a: 1 });
  expect(__test.extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 });
  expect(__test.extractJson('Вот сайт: {"a":3} — готово')).toEqual({ a: 3 });
  expect(() => __test.extractJson("not json")).toThrow(/JSON/);
});

test("buildMessages has full and compact contracts", () => {
  const full = __test.buildMessages("кофейня", "full");
  const compact = __test.buildMessages("кофейня", "compact");
  expect(full[0].content).toContain("JSON");
  expect(compact[0].content).toContain("ОДИН файл");
  expect(full[1].content).toContain("кофейня");
});

test("addPlaceholderImages replaces raster refs and adds SVGs", () => {
  const files = [{ rel: "index.html", content: '<img src="images/1.jpg"><img src="images/2.png">' }];
  const out = __test.addPlaceholderImages(files);
  expect(out[0].content).toContain("images/1.svg");
  expect(out.filter((f) => f.rel.endsWith(".svg"))).toHaveLength(2);
});

test("ensureRuntime adds app.js and reveal fallback", () => {
  const files = [{ rel: "index.html", content: '<script src="js/app.js"></script><body></body>' }];
  const out = __test.ensureRuntime(files);
  expect(out.some((f) => f.rel === "js/app.js")).toBe(true);
  expect(out[0].content).toContain('classList.add("visible")');
});

test("assertCompleteHtml rejects truncated HTML", () => {
  expect(() => __test.assertCompleteHtml([{ rel: "index.html", content: "<html><body>x" }])).toThrow(/обрезан/);
  expect(() => __test.assertCompleteHtml([{ rel: "index.html", content: "<html><body>x</body></html>" }])).not.toThrow();
});

test("injectErrorTracker inserts a tracker into index.html", () => {
  const files = [{ rel: "index.html", content: "<html><body>x</body></html>" }];
  const out = __test.injectErrorTracker(files, "p1");
  expect(out[0].content).toContain("/api/track-error/p1");
});

test("generate returns 404 for a project of another user", async () => {
  prisma.project.findFirst.mockResolvedValue(null);
  const r = res();
  await c.generate(req({ description: "сайт" }, { id: "p1" }), r);
  expect(r.statusCode).toBe(404);
  expect(llm.complete).not.toHaveBeenCalled();
});

test("generate writes a valid site and queues deploy", async () => {
  llm.complete.mockResolvedValue({
    text: JSON.stringify({
      name: "Coffee",
      files: { "index.html": "<html><head></head><body><h1>Кофе</h1></body></html>" },
    }),
    model: "mock", costRub: 0.5,
  });
  const r = res();
  await c.generate(req({ description: "кофейня", name: "My Coffee" }, { id: "p1" }), r);
  expect(r.statusCode).toBe(200);
  expect(r.body).toMatchObject({ ok: true, task_id: "task1", name: "My Coffee" });
  expect(prisma.project.update).toHaveBeenCalled();
  expect(queue.addJob).toHaveBeenCalledWith("deploy", { projectId: "p1", source: "local" });
  const html = await fs.readFile(path.join(require("os").tmpdir(), "nb-sitegen-test", "p1", "index.html"), "utf8");
  expect(html).toContain("Кофе");
});

test("generate returns 502 after two invalid model answers", async () => {
  llm.complete.mockResolvedValue({ text: "not json", model: "mock", costRub: 0 });
  const r = res();
  await c.generate(req({ description: "кофейня" }, { id: "p1" }), r);
  expect(r.statusCode).toBe(502);
  expect(llm.complete).toHaveBeenCalledTimes(2);
});
