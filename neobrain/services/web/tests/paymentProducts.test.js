// Регресс-тест на формирование заказа Robokassa (resolveProduct).
//
// История: в ветке hosting_starter/hosting_agency стояло
//   description = isAgency ? ... : ...;
// ДО объявления `let description` ниже по функции. Из-за TDZ это
// ReferenceError, то есть покупка тарифа «Профи»/«Агентство» — главный CTA
// на странице тарифов — падала с 500. Тест ловит именно такой класс ошибки:
// прошёлся по ВСЕМ продуктам и требует, чтобы ни один не бросал.
//
// БД и сеть не нужны: функция чистая.

const { resolveProduct } = require("../src/controllers/paymentController");

// Минимальные валидные тела для каждого продукта (см. createSchema).
const CASES = [
  { product: "subscription_starter", body: {} },
  { product: "subscription_pro", body: {} },
  { product: "subscription_starter", body: { period: "year" } },
  { product: "subscription_pro", body: { period: "year" } },
  { product: "education_support", body: { amountRub: 100 } },
  { product: "asset_source", body: { gameSlug: "ocean-2048" } },
  { product: "balance_topup", body: { amountRub: 500 } },
  { product: "hosting_starter", body: {} },
  { product: "hosting_agency", body: {} },
  { product: "hosting_starter", body: { period: "year" } },
  { product: "hosting_agency", body: { period: "year" } },
];

describe("resolveProduct (Robokassa checkout)", () => {
  test.each(CASES)("$product $body — не бросает и даёт сумму/описание", ({ product, body }) => {
    let res;
    expect(() => {
      res = resolveProduct(product, body);
    }).not.toThrow();

    expect(res).toBeTruthy();
    expect(res.error).toBeUndefined();
    expect(typeof res.description).toBe("string");
    expect(res.description.length).toBeGreaterThan(0);
    expect(res.amountRub).toBeGreaterThan(0);
  });

  test("hosting_starter: правильная метка и цена 490 ₽ за месяц", () => {
    const res = resolveProduct("hosting_starter", {});
    expect(res.description).toContain("Профи");
    expect(res.amountRub).toBe(490);
    expect(res.meta.plan).toBe("starter");
    expect(res.meta.durationDays).toBe(30);
  });

  test("hosting_agency: метка «Агентство» и цена 1490 ₽", () => {
    const res = resolveProduct("hosting_agency", {});
    expect(res.description).toContain("Агентство");
    expect(res.amountRub).toBe(1490);
    expect(res.meta.plan).toBe("pro");
  });

  test("годовая оплата хостинга: 12 месяцев со скидкой 20%", () => {
    const month = resolveProduct("hosting_starter", {});
    const year = resolveProduct("hosting_starter", { period: "year" });
    expect(year.amountRub).toBe(Math.round(month.amountRub * 12 * 0.8));
    expect(year.meta.durationDays).toBe(365);
  });

  test("пополнение вне диапазона 100…50000 возвращает ошибку, а не бросает", () => {
    expect(resolveProduct("balance_topup", { amountRub: 50 }).error).toBeTruthy();
    expect(resolveProduct("balance_topup", { amountRub: 60000 }).error).toBeTruthy();
  });
});
