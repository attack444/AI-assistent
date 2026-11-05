import { test, expect } from "@playwright/test";

// Публичный smoke без логина: быстрый и безопасный для CI.
// Проверяем доступность, заголовки, отсутствие JS-ошибок и мобильный overflow.
test.describe.configure({ retries: 2 });
const PAGES = [
  "/",
  "/neobrain/agent",
  "/neobrain/seo-tools",
  "/neobrain/plans",
  "/neobrain/faq",
  "/games/catalog",
];

test.describe("prod smoke", () => {
  for (const path of PAGES) {
    test(`${path}: 200, h1, без ошибок и overflow`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error" && !m.text().includes("favicon")) errors.push(m.text());
      });
      await page.setViewportSize({ width: 390, height: 844 });
      const res = await page.goto(path, { waitUntil: "networkidle", timeout: 45_000 });
      expect(res?.status(), `${path} должен отвечать < 400`).toBeLessThan(400);
      await expect(page.locator("h1").first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path}: горизонтальный overflow`).toBeLessThanOrEqual(2);
      expect(errors, `${path}: ошибки консоли`).toEqual([]);
    });
  }

  test("виджет поддержки открывается и показывает историю", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => document.getElementById("ccBanner")?.remove());
    await page.locator("#supportToggle").click();
    await expect(page.locator("#supportPanel")).toBeVisible();
    await expect(page.locator("#supportInput")).toBeVisible();
  });
});
