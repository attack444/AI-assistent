jest.mock("../src/db", () => ({
  project: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  workspace: { findUnique: jest.fn() },
}));
jest.mock("../src/redis", () => ({}));
jest.mock("../src/queue", () => ({ addJob: jest.fn() }));
jest.mock("../src/config", () => {
  const os = require("os");
  const path = require("path");
  return { sitesRoot: path.join(os.tmpdir(), "nb-project-controller-test") };
});
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/utils/git", () => ({ clonePublicRepo: jest.fn() }));
jest.mock("../src/projectTemplates", () => ({ get: jest.fn(), apply: jest.fn() }));
jest.mock("../src/domainService", () => ({}));
jest.mock("../src/hostingLimits", () => ({ effectivePlan: jest.fn(), GB: 1024 }));
jest.mock("../src/utils/dirSize", () => ({ dirSize: jest.fn() }));
jest.mock("../src/utils/ssrf", () => ({ fetchPublic: jest.fn() }));
jest.mock("../src/utils/workspaceAccess", () => ({
  projectWhere: jest.fn(async () => ({ ownerId: "u1" })),
  roleForProject: jest.fn(async () => ({ role: "owner" })),
  ensurePersonalWorkspace: jest.fn(async () => ({ id: "w1" })),
  roleForWorkspace: jest.fn(async () => "owner"),
  atLeast: jest.fn(() => true),
}));

const fs = require("fs/promises");
const path = require("path");
const prisma = require("../src/db");
const access = require("../src/utils/workspaceAccess");
const templates = require("../src/projectTemplates");
const gitUtils = require("../src/utils/git");
const c = require("../src/controllers/projectController");
const ROOT = path.join(require("os").tmpdir(), "nb-project-controller-test");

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
  protocol: "https", get: () => "neobrain.site",
});

beforeEach(async () => {
  jest.clearAllMocks();
  access.atLeast.mockReturnValue(true);
  templates.get.mockReturnValue(null);
  templates.apply.mockResolvedValue(undefined);
  gitUtils.clonePublicRepo.mockResolvedValue(undefined);
  prisma.workspace.findUnique.mockResolvedValue({ ownerId: "u1" });
  prisma.project.findMany.mockResolvedValue([
    { id: "p1", name: "One", slug: "one" },
    { id: "p2", name: "Two", slug: "two" },
  ]);
  prisma.project.create.mockImplementation(async ({ data }) => ({ id: "p1", ...data }));
  prisma.project.findUnique.mockResolvedValue(null);
  prisma.project.update.mockImplementation(async ({ data }) => ({ id: "p1", ...data }));
  prisma.project.delete.mockResolvedValue({});
  await fs.rm(ROOT, { recursive: true, force: true });
});

test("list adds roles to projects", async () => {
  access.roleForProject
    .mockResolvedValueOnce({ role: "owner" })
    .mockResolvedValueOnce({ role: "viewer" });
  const r = res();
  await c.list(req(), r);
  expect(r.body.projects).toHaveLength(2);
  expect(r.body.projects[0].role).toBe("owner");
  expect(r.body.projects[1].role).toBe("viewer");
});

test("create rejects a workspace without editor rights", async () => {
  access.atLeast.mockReturnValueOnce(false);
  const r = res();
  await c.create(req({ name: "X" }), r);
  expect(r.statusCode).toBe(403);
  expect(prisma.project.create).not.toHaveBeenCalled();
});

test("create rejects an unknown template", async () => {
  templates.get.mockReturnValueOnce(null);
  const r = res();
  await c.create(req({ name: "X", template: "nope" }), r);
  expect(r.statusCode).toBe(400);
});

test("create writes the starter page and a unique slug", async () => {
  const r = res();
  await c.create(req({ name: "My Site" }), r);
  expect(r.body.ok).toBe(true);
  expect(prisma.project.create).toHaveBeenCalled();
  expect(prisma.project.update).toHaveBeenCalled();
  const html = await fs.readFile(path.join(ROOT, "p1", "index.html"), "utf8");
  expect(html).toContain("My Site");
});

test("create rolls back when clone fails", async () => {
  gitUtils.clonePublicRepo.mockRejectedValueOnce(Object.assign(new Error("clone"), { stderr: "denied" }));
  const r = res();
  await c.create(req({ name: "Repo", repoUrl: "https://github.com/a/b" }), r);
  expect(r.statusCode).toBe(422);
  expect(prisma.project.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
});
