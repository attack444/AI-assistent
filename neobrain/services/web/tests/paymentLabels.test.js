// =============================================================================
//  Оплата: метки продуктов в счёте. Регресс-тест на баг «платишь за год —
//  в счёте 30 дней» (2026-10-30, реальный счёт Робокассы на 14 304 ₽).
// =============================================================================
const { PRODUCT_LABELS } = require("../src/controllers/paymentController");

describe("метки продуктов в счёте", () => {
  const PLANS = ["subscription_starter", "subscription_pro", "hosting_starter", "hosting_agency"];

  test("у каждого плана есть месячная метка с «30 дней»", () => {
    for (const p of PLANS) {
      expect(PRODUCT_LABELS[p]).toBeDefined();
      expect(PRODUCT_LABELS[p]).toMatch(/30 дней/);
    }
  });

  test("у каждого плана есть годовая метка с «12 месяцев»", () => {
    for (const p of PLANS) {
      const label = PRODUCT_LABELS[`${p}_year`];
      expect(label).toBeDefined();
      expect(label).toMatch(/12 месяцев/);
    }
  });

  test("годовая метка не содержит «30 дней» (главный баг)", () => {
    for (const p of PLANS) {
      expect(PRODUCT_LABELS[`${p}_year`]).not.toMatch(/30 дней/);
    }
  });

  test("месячная метка не содержит «12 месяцев»", () => {
    for (const p of PLANS) {
      expect(PRODUCT_LABELS[p]).not.toMatch(/12 месяцев/);
    }
  });

  test("хостинг: годовой вариант отличается от месячного", () => {
    expect(PRODUCT_LABELS.hosting_agency_year).not.toBe(PRODUCT_LABELS.hosting_agency);
    expect(PRODUCT_LABELS.hosting_agency_year).toMatch(/Агентство/);
    expect(PRODUCT_LABELS.hosting_agency_year).toMatch(/12 месяцев/);
  });
});
