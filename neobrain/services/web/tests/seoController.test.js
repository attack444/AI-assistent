jest.mock("../src/db", () => ({
  project: { findFirst: jest.fn() },
  seoAuditReport: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
}));
jest.mock("../src/queue", () => ({ addJob: jest.fn(), getJobStatusForUser: jest.fn() }));
jest.mock("../src/llm", () => ({ complete: jest.fn(), logCached: jest.fn() }));
jest.mock("../src/middleware/cache", () => ({ key: jest.fn(() => "k"), get: jest.fn(), set: jest.fn() }));
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));
jest.mock("../src/utils/seoPageAudit", () => ({ auditPageUrl: jest.fn() }));

const prisma = require("../src/db");
const queue = require("../src/queue");
const llm = require("../src/llm");
const cache = require("../src/middleware/cache");
const seoAudit = require("../src/utils/seoPageAudit");
const c = require("../src/controllers/seoController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}, params = {}, query = {}) => ({ body, params, query, user: { id: "u1" } });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.project.findFirst.mockResolvedValue({ id: "p1" });
  queue.addJob.mockResolvedValue("task1");
  queue.getJobStatusForUser.mockResolvedValue({ state: "completed" });
  llm.complete.mockResolvedValue({ title: "T", description: "D", model: "m", costRub: 1 });
  cache.get.mockResolvedValue(null);
  seoAudit.auditPageUrl.mockResolvedValue({ score: 90, grade: "A" });
  prisma.seoAuditReport.findMany.mockResolvedValue([]);
  prisma.seoAuditReport.count.mockResolvedValue(0);
  prisma.seoAuditReport.findFirst.mockResolvedValue(null);
});

test("enqueueAudit rejects a foreign project and enqueues own", async () => {
  prisma.project.findFirst.mockResolvedValueOnce(null);
  let r = res();
  await c.enqueueAudit(req({ projectId: "11111111-1111-4111-8111-111111111111", urls: ["https://a.ru"] }), r);
  expect(r.statusCode).toBe(403);

  r = res();
  await c.enqueueAudit(req({ urls: ["https://a.ru"] }), r);
  expect(r.statusCode).toBe(202);
  expect(r.body.task_id).toBe("task1");
});

test("taskStatus maps queue names and delegates ownership check", async () => {
  const r = res();
  await c.taskStatus(req({}, { queue: "seo-audit", id: "1" }), r);
  expect(queue.getJobStatusForUser).toHaveBeenCalledWith("seoAudit", "1", { id: "u1" });
  expect(r.body.state).toBe("completed");
});

test("generateMeta returns cached and fresh results", async () => {
  cache.get.mockResolvedValueOnce({ title: "Cached", model: "m" });
  let r = res();
  await c.generateMeta(req({ text: "some text", url: "https://a.ru" }), r);
  expect(r.body.cached).toBe(true);

  r = res();
  await c.generateMeta(req({ text: "some text", url: "https://a.ru" }), r);
  expect(r.body.cached).toBe(false);
  expect(llm.complete).toHaveBeenCalled();
});

test("generateMeta returns 502 on provider failure", async () => {
  llm.complete.mockRejectedValueOnce(new Error("llm down"));
  const r = res();
  await c.generateMeta(req({ text: "some text" }), r);
  expect(r.statusCode).toBe(502);
});

test("quickCheck and auditOne call the page auditor", async () => {
  let r = res();
  await c.quickCheck(req({ url: "https://a.ru" }), r);
  expect(r.body.score).toBe(90);

  r = res();
  await c.auditOne(req({ url: "https://a.ru" }), r);
  expect(seoAudit.auditPageUrl).toHaveBeenCalled();
});

test("listReports maps rows and reportPdf returns 404 for missing", async () => {
  prisma.seoAuditReport.findMany.mockResolvedValueOnce([{ id: "r1", url: "https://a.ru", score: 90, grade: "A", createdAt: new Date() }]);
  let r = res();
  await c.listReports(req(), r);
  expect(r.body.reports).toHaveLength(1);

  r = res();
  await c.reportPdf(req({}, { id: "nope" }), r);
  expect(r.statusCode).toBe(404);
});
