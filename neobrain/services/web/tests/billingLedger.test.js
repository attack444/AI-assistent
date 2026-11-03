// Инвариант ledger: hold = release + debit. Чистая логика, БД не нужна.
const { auditTaskBalance } = require("../src/billingLedger");

const e = (kind, amountRub) => ({ kind, amountRub });

describe("billingLedger.auditTaskBalance", () => {
  test("завершённая задача: hold = release + debit", () => {
    const r = auditTaskBalance({
      status: "completed",
      entries: [e("hold", 0.05), e("debit", 0.01), e("release", 0.04)],
    });
    expect(r.ok).toBe(true);
    expect(r.net).toBe(0);
  });

  test("завершённая задача без release — расхождение", () => {
    const r = auditTaskBalance({
      status: "completed",
      entries: [e("hold", 0.05), e("debit", 0.01)],
    });
    expect(r.ok).toBe(false);
    expect(r.net).toBeCloseTo(0.04);
  });

  test("running: остаток hold допустим, отрицательный — нет", () => {
    expect(auditTaskBalance({
      status: "running",
      entries: [e("hold", 0.05), e("debit", 0.01), e("release", 0.01)],
    }).ok).toBe(true);
    expect(auditTaskBalance({
      status: "running",
      entries: [e("hold", 0.05), e("release", 0.06)],
    }).ok).toBe(false);
  });

  test("refund не участвует в инварианте резерва", () => {
    const r = auditTaskBalance({
      status: "failed",
      entries: [e("hold", 0.05), e("debit", 0.01), e("release", 0.04), e("refund", 0.01)],
    });
    expect(r.ok).toBe(true);
  });
});
