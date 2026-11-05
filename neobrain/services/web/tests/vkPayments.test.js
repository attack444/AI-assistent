jest.mock("../src/config", () => ({
  vkPayments: { secret: "sec", serviceAccessKey: "", apiVersion: "5.199", skipSignature: true },
  isVkPaymentsConfigured: jest.fn(() => true),
}));
jest.mock("../src/db", () => ({ vkGrant: { create: jest.fn() } }));

const crypto = require("crypto");
const config = require("../src/config");
const prisma = require("../src/db");
const c = require("../src/controllers/vkPaymentsController");

function res() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = (body = {}) => ({ body, query: {} });

beforeEach(() => {
  jest.clearAllMocks();
  config.isVkPaymentsConfigured.mockReturnValue(true);
  config.vkPayments.skipSignature = true;
  prisma.vkGrant.create.mockResolvedValue({ id: "g1" });
});

test("md5 matches a known digest", () => {
  expect(c.md5("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
});

test("verifySignature respects skip and validates a real signature", () => {
  expect(c.verifySignature({})).toBe(true);
  config.vkPayments.skipSignature = false;
  const body = { order_id: "1", status: "chargeable", item: "donate_small" };
  const pairs = Object.keys(body).filter((k) => !["sig", "signature", "type"].includes(k)).sort().map((k) => `${k}=${body[k]}`).join("");
  body.sig = crypto.createHash("md5").update(pairs + "sec").digest("hex");
  expect(c.verifySignature(body)).toBe(true);
  body.sig = "bad";
  expect(c.verifySignature(body)).toBe(false);
});

test("notify returns 503 when VK payments are not configured", async () => {
  config.isVkPaymentsConfigured.mockReturnValueOnce(false);
  const r = res();
  await c.notify(req({}), r);
  expect(r.statusCode).toBe(503);
});

test("notify rejects an unknown notification type", async () => {
  const r = res();
  await c.notify(req({ notification_type: "other" }), r);
  expect(r.statusCode).toBe(400);
});

test("get_item returns a known item and an error for unknown", async () => {
  let r = res();
  await c.notify(req({ notification_type: "get_item", item: "donate_small" }), r);
  expect(r.body.response).toMatchObject({ item_id: "donate_small", price: 10 });

  r = res();
  await c.notify(req({ notification_type: "get_item_test", item: "nope" }), r);
  expect(r.body.error.error_code).toBe(20);
});

test("chargeable writes a VkGrant and duplicate is idempotent", async () => {
  let r = res();
  await c.notify(req({ notification_type: "order_status_change", status: "chargeable", order_id: "77", user_id: "42", item: "donate_small" }), r);
  expect(prisma.vkGrant.create).toHaveBeenCalledWith({
    data: { vkUserId: "42", orderId: "77", pearls: 1000 },
  });
  expect(r.body.response.order_id).toBe(77);

  prisma.vkGrant.create.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
  r = res();
  await c.notify(req({ notification_type: "order_status_change", status: "chargeable", order_id: "77", user_id: "42", item: "donate_small" }), r);
  expect(r.body.response.order_id).toBe(77);
});

test("chargeable rejects unknown item and missing ids; refund is acknowledged", async () => {
  let r = res();
  await c.notify(req({ notification_type: "order_status_change", status: "chargeable", order_id: "1", user_id: "2", item: "nope" }), r);
  expect(r.body.error.error_code).toBe(20);

  r = res();
  await c.notify(req({ notification_type: "order_status_change", status: "chargeable", order_id: "", user_id: "", item: "donate_small" }), r);
  expect(r.body.error.error_code).toBe(1);

  r = res();
  await c.notify(req({ notification_type: "order_status_change", status: "refunded", order_id: "77", user_id: "42" }), r);
  expect(prisma.vkGrant.create).toHaveBeenCalledTimes(0);
});
