jest.mock("../src/db", () => ({
  supportFaq: { findMany: jest.fn(), create: jest.fn(), delete: jest.fn() },
  supportTicket: { create: jest.fn(), findMany: jest.fn() },
}));
jest.mock("../src/llm", () => ({ complete: jest.fn() }));
jest.mock("../src/notify", () => ({ sendAdminAlert: jest.fn(() => Promise.resolve()) }));
jest.mock("../src/utils/analytics", () => ({ recordEvent: jest.fn() }));

const prisma = require("../src/db");
const llm = require("../src/llm");
const notify = require("../src/notify");
const c = require("../src/controllers/supportController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.supportFaq.findMany.mockResolvedValue([{ question: "Q", answer: "A" }]);
  prisma.supportTicket.create.mockResolvedValue({ id: "t12345678" });
  prisma.supportTicket.findMany.mockResolvedValue([]);
  prisma.supportFaq.create.mockResolvedValue({ id: "f1" });
  prisma.supportFaq.delete.mockResolvedValue({});
  llm.complete.mockResolvedValue({ text: "Ответ" });
});

test("looksCritical detects billing/access keywords", () => {
  expect(c.looksCritical("не могу войти в аккаунт")).toBe(true);
  expect(c.looksCritical("как создать проект")).toBe(false);
});

test("ask answers noncritical and critical questions", async () => {
  let r = res();
  await c.ask({ body: { message: "как создать проект" }, user: { id: "u1" } }, r);
  expect(r.body.status).toBe("resolved");
  expect(r.body.response).toBe("Ответ");

  r = res();
  await c.ask({ body: { message: "верните деньги за оплату" }, user: null }, r);
  expect(r.body.status).toBe("pending_admin");
  expect(notify.sendAdminAlert).toHaveBeenCalled();
});

test("ask falls back when the model fails", async () => {
  llm.complete.mockRejectedValueOnce(new Error("down"));
  const r = res();
  await c.ask({ body: { message: "как дела" }, user: null }, r);
  expect(r.body.response).toContain("не получилось");
});

test("tickets and FAQ CRUD", async () => {
  let r = res();
  await c.listTickets({}, r);
  expect(r.body.tickets).toEqual([]);

  r = res();
  await c.listFaq({}, r);
  expect(r.body.faq).toHaveLength(1);

  r = res();
  await c.createFaq({ body: { question: "Q", answer: "A" } }, r);
  expect(r.body.ok).toBe(true);

  r = res();
  await c.deleteFaq({ params: { id: "f1" } }, r);
  expect(r.body).toEqual({ ok: true });
});
