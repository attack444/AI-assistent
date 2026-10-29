import { test, expect } from "@playwright/test";

// Визуальные регрессии ключевых страниц. Первый прогон создаёт эталоны:
//   npx playwright test tests/visual.spec.ts --update-snapshots
// Дальше обычный прогон сравнивает скриншоты и падает при расхождении.

const CASES = [
  { path: "/neobrain/login", name: "login" },
  { path: "/", name: "home" },
  { path: "/neobrain/plans", name: "plans" },
  { path: "/help", name: "help" },
];

for (const vp of [
  { name: "desktop", width: 1366, height: 768 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(`visual ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test.beforeEach(async ({ context }) => {
      // Тема «auto» зависит от времени суток — для скриншотов фиксируем светлую.
      await context.addCookies([
        { name: "nb_theme_neobrain", value: "light", domain: "neobrain.site", path: "/" },
      ]);
    });

    for (const c of CASES) {
      test(`${c.name}`, async ({ page }) => {
        // Внешние виджеты (VK ID) могут грузиться с разной задержкой — маскируем.
        await page.addInitScript(() => {
          try { localStorage.setItem("nb_consent_v1_neobrain", "accepted"); } catch (e) {}
        });
        await page.goto(c.path, { waitUntil: "load" });
        await page.waitForTimeout(500);
        await expect(page).toHaveScreenshot(`${c.name}-${vp.name}.png`, {
          fullPage: true,
          timeout: 30000,
          animations: "disabled",
          maxDiffPixelRatio: vp.name === "mobile" ? 0.03 : 0.02,
          mask: [page.locator(".vk-id-widget"), page.locator(".ya-btn")],
        });
      });
    }
  });
}
