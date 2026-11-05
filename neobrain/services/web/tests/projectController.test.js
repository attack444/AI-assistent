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
  deployLog: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn() },
  projectMemory: { findMany: jest.fn(), deleteMany: jest.fn() },
}));
jest.mock("../src/redis", () => ({ hgetall: jest.fn() }));
jest.mock("../src/queue", () => ({ addJob: jest.fn() }));
jest.mock("../src/config", () => {
  const os = require("os");
  const path = require("path");
  return { sitesRoot: path.join(os.tmpdir(), "nb-project-controller-test") };
});
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/utils/git", () => ({
  clonePublicRepo: jest.fn(),
  ensureGitRepo: jest.fn(),
  logVersions: jest.fn(),
  diffFrom: jest.fn(),
  lastAgentChange: jest.fn(),
  revertLast: jest.fn(),
  resetTo: jest.fn(),
  rollback: jest.fn(),
}));
jest.mock("../src/projectTemplates", () => ({ get: jest.fn(), apply: jest.fn() }));
jest.mock("../src/domainService", () => ({
  DOMAIN_ROOT: "neobrain.site",
  getJobStatus: jest.fn(),
  provisionSubdomain: jest.fn(),
  provisionCustomDomain: jest.fn(),
}));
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
const domainService = require("../src/domainService");
const c = require("../src/controllers/projectController");
const ROOT = path.join(require("os").tmpdir(), "nb-project-controller-test");

function res() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    sent: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    set(k, v) { this.headers[k] = v; },
    send(body) { this.sent = body; this.body = body; return this; },
  };
}
const req = (body = {}, params = {}, query = {}) => ({
  body, params, query, user: { id: "u1" }, projectOwnerId: "u1",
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
  prisma.deployLog.findMany.mockResolvedValue([{ id: "d1", status: "success" }]);
  prisma.deployLog.count.mockResolvedValue(1);
  prisma.deployLog.findFirst.mockResolvedValue({ createdAt: new Date("2026-01-01") });
  prisma.projectMemory.findMany.mockResolvedValue([{ id: "m1", content: "fact" }]);
  prisma.projectMemory.deleteMany.mockResolvedValue({ count: 1 });
  require("../src/redis").hgetall.mockResolvedValue({});
  require("../src/hostingLimits").effectivePlan.mockResolvedValue({ name: "free", diskBytes: 1000, trafficBytes: 2000, sites: 1 });
  require("../src/utils/dirSize").dirSize.mockResolvedValue(100);
  require("../src/queue").addJob.mockResolvedValue("task1");
  gitUtils.ensureGitRepo.mockResolvedValue();
  gitUtils.logVersions.mockResolvedValue([{ sha: "abc", message: "v1" }]);
  gitUtils.lastAgentChange.mockResolvedValue({ diff: "+x" });
  gitUtils.diffFrom.mockResolvedValue({ diff: "+y" });
  gitUtils.revertLast.mockResolvedValue({ reverted: true });
  gitUtils.resetTo.mockResolvedValue();
  gitUtils.rollback.mockResolvedValue({ ok: true });
  domainService.getJobStatus.mockResolvedValue({ status: "active" });
  domainService.provisionSubdomain.mockResolvedValue({ ok: true, slug: "demo", host: "demo.neobrain.site", status: "active" });
  domainService.provisionCustomDomain.mockResolvedValue({ ok: true, slug: "custom", host: "kofe.ru", status: "active" });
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

test("versions, diff and revert use git helpers", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", status: "live", type: "static" });
  let r = res();
  await c.versions(req({}, { id: "p1" }), r);
  expect(r.body.versions[0].sha).toBe("abc");

  r = res();
  await c.diffProject(req({}, { id: "p1" }), r);
  expect(r.body.diff).toBe("+x");

  r = res();
  await c.revertProject(req({}, { id: "p1" }), r);
  expect(gitUtils.revertLast).toHaveBeenCalled();
  expect(r.body.ok).toBe(true);
});

test("restoreVersion restores a hash and queues deploy for live project", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", status: "live", type: "static" });
  const r = res();
  await c.restoreVersion(req({}, { id: "p1", hash: "abc" }), r);
  expect(gitUtils.resetTo).toHaveBeenCalledWith(expect.any(String), "abc");
  expect(r.body.restored).toBe("abc");
});

test("getDomain and setDomain expose subdomain/custom states", async () => {
  prisma.project.findFirst.mockResolvedValue({
    id: "p1", name: "Demo", slug: "demo", domain: "kofe.ru", type: "static", status: "live",
  });
  let r = res();
  await c.getDomain(req({}, { id: "p1" }), r);
  expect(r.body.subdomain.host).toBe("demo.neobrain.site");
  expect(r.body.custom.domain).toBe("kofe.ru");

  prisma.project.findFirst.mockResolvedValue({ id: "p1" });
  r = res();
  await c.setDomain(req({ type: "subdomain" }, { id: "p1" }), r);
  expect(r.body).toMatchObject({ ok: true, type: "subdomain", slug: "demo" });

  r = res();
  await c.setDomain(req({ type: "custom", domain: "kofe.ru" }, { id: "p1" }), r);
  expect(r.body).toMatchObject({ ok: true, type: "custom", host: "kofe.ru" });

  r = res();
  await c.setDomain(req({ type: "bad" }, { id: "p1" }), r);
  expect(r.statusCode).toBe(400);
});

test("exportZip returns a zip and 404 without files/project", async () => {
  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", name: "Demo" });
  await fs.mkdir(path.join(ROOT, "p1"), { recursive: true });
  await fs.writeFile(path.join(ROOT, "p1", "index.html"), "<h1>x</h1>");
  let r = res();
  await c.exportZip(req({}, { id: "p1" }), r);
  expect(Buffer.isBuffer(r.sent)).toBe(true);
  expect(r.headers["Content-Type"]).toContain("zip");

  prisma.project.findFirst.mockResolvedValueOnce(null);
  r = res();
  await c.exportZip(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);
});

test("getDeploys, getVisits and getMetrics expose project telemetry", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", type: "static", status: "live", slug: "demo" });
  let r = res();
  await c.getDeploys(req({}, { id: "p1" }), r);
  expect(r.body.total).toBe(1);
  expect(r.body.deploys).toHaveLength(1);

  r = res();
  await c.getVisits(req({}, { id: "p1" }), r);
  expect(r.body.visits.today).toBe(0);

  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", type: "dynamic", status: "live" });
  r = res();
  await c.getVisits(req({}, { id: "p1" }), r);
  expect(r.body.visits).toBeNull();

  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", type: "static" });
  r = res();
  await c.getMetrics(req({}, { id: "p1" }), r);
  expect(r.body.message).toContain("dynamic");
});

test("status and project memory endpoints", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", name: "Demo" });
  let r = res();
  await c.status(req({}, { id: "p1" }), r);
  expect(r.body.project.name).toBe("Demo");

  r = res();
  await c.listMemory(req({}, { id: "p1" }), r);
  expect(r.body.memories[0].content).toBe("fact");

  r = res();
  await c.deleteMemory(req({}, { id: "p1", memId: "m1" }), r);
  expect(prisma.projectMemory.deleteMany).toHaveBeenCalledWith({ where: { id: "m1", projectId: "p1" } });
  expect(r.body).toEqual({ ok: true });
});

test("backup list/restore validates project and backup name", async () => {
  prisma.project.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.backupList(req({}, { id: "p1" }), r);
  expect(r.statusCode).toBe(404);

  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1" });
  await fs.mkdir(path.join(ROOT, ".backups", "p1"), { recursive: true });
  await fs.writeFile(path.join(ROOT, ".backups", "p1", "backup-20260101-000000.tar.gz"), "x");
  r = res();
  await c.backupList(req({}, { id: "p1" }), r);
  expect(r.body.backups).toHaveLength(1);

  r = res();
  await c.backupRestore(req({}, { id: "p1", name: "../evil" }), r);
  expect(r.statusCode).toBe(400);
});

test("staging create/list/promote and usage", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", published: false, type: "static", domain: null, slug: "demo" });
  await fs.mkdir(path.join(ROOT, "p1"), { recursive: true });
  await fs.writeFile(path.join(ROOT, "p1", "index.html"), "live");

  let r = res();
  await c.stagingCreate(req({}, { id: "p1" }), r);
  expect(r.body.ok).toBe(true);

  r = res();
  await c.stagingStatus(req({}, { id: "p1" }), r);
  expect(r.body.exists).toBe(true);

  r = res();
  await c.stagingPromote(req({}, { id: "p1" }), r);
  expect(r.body.ok).toBe(true);

  r = res();
  await c.usage(req({}, { id: "p1" }), r);
  expect(r.body.bytes).toBe(100);
  expect(r.body.plan).toBe("free");
});

test("staging returns 400 when live/stage is absent", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1" });
  let r = res();
  await c.stagingCreate(req({}, { id: "p1" }), r);
  expect(r.statusCode).toBe(400);

  r = res();
  await c.stagingPromote(req({}, { id: "p1" }), r);
  expect(r.statusCode).toBe(400);
});

test("applySafeFixes patches stage HTML and creates robots/sitemap", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", name: "Demo", slug: "demo", domain: null });
  await fs.mkdir(path.join(ROOT, "p1"), { recursive: true });
  await fs.writeFile(path.join(ROOT, "p1", "index.html"), "<html><head></head><body><img src=\"x.png\"></body></html>");
  const r = res();
  await c.applySafeFixes(req({}, { id: "p1" }), r);
  expect(r.body.ok).toBe(true);
  expect(r.body.changes).toEqual(expect.arrayContaining(["robots.txt", "sitemap.xml"]));
  const stageHtml = await fs.readFile(path.join(ROOT, "p1-stage", "index.html"), "utf8");
  expect(stageHtml).toContain('lang="ru"');
  expect(stageHtml).toContain('alt=""');
});

test("applySafeFixes returns 400 without index.html", async () => {
  prisma.project.findFirst.mockResolvedValue({ id: "p1", name: "Demo", slug: "demo" });
  await fs.mkdir(path.join(ROOT, "p1"), { recursive: true });
  const r = res();
  await c.applySafeFixes(req({}, { id: "p1" }), r);
  expect(r.statusCode).toBe(400);
});

test("domainStatus handles missing host and DNS/HTTPS results", async () => {
  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", domain: null, slug: null });
  let r = res();
  await c.domainStatus(req({}, { id: "p1" }), r);
  expect(r.body.host).toBeNull();

  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", domain: "kofe.ru", slug: "demo" });
  const dns = require("dns").promises;
  const spy = jest.spyOn(dns, "resolve4").mockResolvedValue(["1.2.3.4"]);
  require("../src/utils/ssrf").fetchPublic.mockResolvedValueOnce({ status: 200, body: { cancel: jest.fn() } });
  r = res();
  await c.domainStatus(req({}, { id: "p1" }), r);
  expect(r.body.dnsOk).toBe(true);
  expect(r.body.httpsOk).toBe(true);
  spy.mockRestore();
});


test("deployLocal, remove and rollback handle projects", async () => {
  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", status: "draft", type: "static" });
  let r = res();
  await c.deployLocal(req({}, { id: "p1" }), r);
  expect(r.statusCode).toBe(202);
  expect(require("../src/queue").addJob).toHaveBeenCalled();

  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1" });
  r = res();
  await c.remove(req({}, { id: "p1" }), r);
  expect(prisma.project.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
  expect(r.body.removed).toBe(true);

  prisma.project.findFirst.mockResolvedValueOnce({ id: "p1", status: "live", type: "static" });
  gitUtils.rollback.mockResolvedValueOnce({ ok: true });
  r = res();
  await c.rollback(req({}, { id: "p1" }), r);
  expect(r.body.ok).toBe(true);

  gitUtils.rollback.mockResolvedValueOnce({ ok: false, error: "no history" });
  r = res();
  await c.rollback(req({}, { id: "p1" }), r);
  expect(r.statusCode).toBe(400);
});

test("deployLocal and remove return 404 for a missing project", async () => {
  prisma.project.findFirst.mockResolvedValue(null);
  let r = res();
  await c.deployLocal(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);

  r = res();
  await c.remove(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);
});