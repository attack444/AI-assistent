import { test, expect } from "@playwright/test";

test("Первый сайт: модалка показывается 1 раз", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();

  await page.goto("https://neobrain.site/neobrain/login", { waitUntil: "networkidle" });
  await page.fill('#loginForm input[name="email"]', "demo@neobrain.site");
  await page.fill('#loginForm input[name="password"]', "password123");
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL("**/neobrain/cabinet", { timeout: 15000 });

  // 1. Модалка должна появиться (ждём до 5 сек — fetch + показ)
  const modal = page.locator("#firstSiteModal");
  await expect(modal).toBeVisible({ timeout: 5000 });
  await expect(modal).toContainText("Поздравляем");
  console.log("  ✅ модалка показалась");

  // 2. URL внутри модалки
  const urlText = await page.locator("#firstSiteUrlBox").innerText();
  expect(urlText).toContain(".neobrain.site");
  console.log("  URL:", urlText);

  await page.screenshot({ path: "/tmp/celebration.png", fullPage: true });

  // 3. Клик «Скопировать ссылку» — не должен скрывать модалку
  await page.click('#firstSiteShare');
  await page.waitForTimeout(500);
  await expect(modal).toBeVisible();
  console.log("  ✅ после «Скопировать» модалка на месте");

  // 4. Клик по фону — модалка закрывается
  await page.locator("#firstSiteModal").click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(1000);
  expect(await modal.isVisible()).toBe(false);
  console.log("  ✅ модалка закрылась");

  // 5. Перезагрузка — не появляется (флаг поставлен)
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(2000);
  expect(await page.locator("#firstSiteModal").isVisible()).toBe(false);
  console.log("  ✅ после reload модалка не появляется");

  await ctx.close();
});
