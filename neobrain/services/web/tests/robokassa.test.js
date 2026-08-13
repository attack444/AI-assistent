describe("robokassa signatures", () => {
  test("resultSignature без Shp — детерминированный md5", () => {
    jest.resetModules();
    process.env.ROBOKASSA_PASSWORD2 = "pass2";
    const robokassa = require("../src/robokassa");
    const sig = robokassa.resultSignature({ outSum: "490.00", invId: "10001", shp: {} });
    expect(sig).toMatch(/^[a-f0-9]{32}$/);
    expect(sig).toBe(robokassa.md5("490.00:10001:pass2"));
  });

  test("paymentSignature с Shp сортирует ключи", () => {
    jest.resetModules();
    process.env.ROBOKASSA_MERCHANT_LOGIN = "shop";
    process.env.ROBOKASSA_PASSWORD1 = "pass1";
    const robokassa = require("../src/robokassa");
    const sig = robokassa.paymentSignature({
      outSum: 490,
      invId: 42,
      shp: { b: "2", a: "1" },
    });
    expect(sig).toBe(robokassa.md5("shop:490.00:42:pass1:Shp_a=1:Shp_b=2"));
  });
});
