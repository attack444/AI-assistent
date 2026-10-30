import { test, expect } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";

test("оплата Starter: кнопка ведёт на Robokassa", async ({ page }) => {
  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill(ADMIN_EMAIL);
  await page.locator('#loginForm input[name="password"]').fill(ADMIN_PASSWORD);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15000 });

  await page.goto("/neobrain/plans");
  await page.waitForLoadState("domcontentloaded");

  const starterBtn = page.locator('[data-pay-product="subscription_starter"]').first();
  const count = await starterBtn.count();
  console.log(`Кнопок "Оплатить Starter": ${count}`);
  if (count === 0) throw new Error("Кнопка оплаты не найдена");

  await starterBtn.click();

  // Cross-origin навигация: waitForURL ненадёжен. Проверяем page.url() в цикле.
  let navigated = false;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1000);
    if (/robokassa\.ru/.test(page.url())) { navigated = true; break; }
  }
  if (!navigated) {
    throw new Error("Оплата не сработала, текущий URL: " + page.url());
  }
  console.log("✅ Редирект на Robokassa:", page.url().slice(0, 150));

  // Проверяем, что URL содержит ключевые параметры
  const url = page.url();
  expect(url).toContain("MerchantLogin=neobrain");
  expect(url).toContain("OutSum=490.00");
});
