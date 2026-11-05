jest.mock("../src/db", () => ({}));
jest.mock("../src/utils/workspaceAccess", () => ({
  roleForProject: jest.fn(),
  atLeast: jest.fn((role, need) => role === "owner" || need === "viewer"),
}));
jest.mock("../src/config", () => {
  const os = require("os");
  const path = require("path");
  return { sitesRoot: path.join(os.tmpdir(), "nb-project-files-test") };
});

const fs = require("fs/promises");
const path = require("path");
const access = require("../src/utils/workspaceAccess");
const c = require("../src/controllers/projectFilesController");
const ROOT = path.join(require("os").tmpdir(), "nb-project-files-test", "p1");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (query = {}, body = {}) => ({
  params: { id: "p1" }, query, body, user: { id: "u1" },
});

beforeEach(async () => {
  jest.clearAllMocks();
  access.roleForProject.mockResolvedValue({ id: "p1", name: "Demo", role: "owner" });
  await fs.rm(ROOT, { recursive: true, force: true });
  await fs.mkdir(ROOT, { recursive: true });
  await fs.writeFile(path.join(ROOT, "index.html"), "<h1>x</h1>");
});

test("listFiles returns a tree and skips .git/secret files", async () => {
  await fs.mkdir(path.join(ROOT, ".git"), { recursive: true });
  await fs.writeFile(path.join(ROOT, ".env"), "SECRET=1");
  await fs.mkdir(path.join(ROOT, "css"), { recursive: true });
  await fs.writeFile(path.join(ROOT, "css", "app.css"), "body{}");
  const r = res();
  await c.listFiles(req(), r);
  expect(r.body.projectId).toBe("p1");
  expect(JSON.stringify(r.body.tree)).not.toContain(".env");
  expect(r.body.tree.some((n) => n.name === "css")).toBe(true);
});

test("listFiles returns 404/403 for inaccessible project", async () => {
  access.roleForProject.mockResolvedValueOnce(null);
  let r = res();
  await c.listFiles(req(), r);
  expect(r.statusCode).toBe(404);

  access.roleForProject.mockResolvedValueOnce({ id: "p1", name: "Demo", role: "viewer" });
  r = res();
  await c.readFile(req({ path: "index.html" }), r);
  expect(r.statusCode).toBe(200);
});

test("readFile validates path and returns content", async () => {
  let r = res();
  await c.readFile(req({ path: "index.html" }), r);
  expect(r.body.content).toBe("<h1>x</h1>");

  r = res();
  await c.readFile(req({ path: "../etc/passwd" }), r);
  expect(r.statusCode).toBe(400);
});

test("writeFile creates a file and rejects traversal", async () => {
  let r = res();
  await c.writeFile(req({}, { path: "js/app.js", content: "console.log(1)" }), r);
  expect(r.body.ok).toBe(true);
  const written = await fs.readFile(path.join(ROOT, "js", "app.js"), "utf8");
  expect(written).toContain("console.log");

  r = res();
  await c.writeFile(req({}, { path: "../escape.js", content: "x" }), r);
  expect(r.statusCode).toBe(400);
});

test("writeFile rejects oversized content", async () => {
  const r = res();
  await c.writeFile(req({}, { path: "big.txt", content: "x".repeat(2 * 1024 * 1024 + 1) }), r);
  expect(r.statusCode).toBe(400);
});
