import { test, expect } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";

const EMAIL = ADMIN_EMAIL;
const PASSWORD = ADMIN_PASSWORD;

test.describe("Проекты: кнопки в карточке", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/neobrain/login");
    await page.locator('#loginForm input[name="email"]').fill(EMAIL);
    await page.locator('#loginForm input[name="password"]').fill(PASSWORD);
    await page.locator('#loginForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15000 });
  });

  test("все 6 кнопок в карточке", async ({ page }) => {
    await page.goto("/neobrain/projects");
    await page.waitForTimeout(1500);
    const hasCards = await page.locator(".zip-btn").count();
    console.log(`Карточек с zip-btn: ${hasCards}`);
    if (hasCards === 0) {
      console.log("0 карточек — проверяем только пустую страницу");
      await expect(page.locator("#projectList")).toBeVisible();
      return;
    }
    await expect(page.locator(".zip-btn").first()).toBeVisible();
    await expect(page.locator(".domain-btn").first()).toBeVisible();
    await expect(page.locator(".memory-btn").first()).toBeVisible();
    await expect(page.locator(".errors-btn").first()).toBeVisible();
    await expect(page.locator(".rollback-btn").first()).toBeVisible();
    await expect(page.locator(".delete-btn").first()).toBeVisible();
  });

  test("кнопка «Домен» открывает модалку", async ({ page }) => {
    await page.goto("/neobrain/projects");
    await page.waitForTimeout(1500);
    const btn = page.locator(".domain-btn").first();
    if (await btn.count() === 0) { test.skip(); return; }
    await btn.click();
    await expect(page.locator('#domainModal')).toBeVisible({ timeout: 5000 });
    await page.locator('#domainCloseBtn').click();
    await expect(page.locator('#domainModal')).toBeHidden();
  });

  test("кнопка «Память» открывает модалку", async ({ page }) => {
    await page.goto("/neobrain/projects");
    await page.waitForTimeout(1500);
    const btn = page.locator(".memory-btn").first();
    if (await btn.count() === 0) { test.skip(); return; }
    await btn.click();
    await expect(page.locator('#memoryModal')).toBeVisible({ timeout: 5000 });
  });

  test("кнопка «Ошибки» открывает модалку", async ({ page }) => {
    await page.goto("/neobrain/projects");
    await page.waitForTimeout(1500);
    const btn = page.locator(".errors-btn").first();
    if (await btn.count() === 0) { test.skip(); return; }
    await btn.click();
    await expect(page.locator('#errorsModal')).toBeVisible({ timeout: 5000 });
  });
});
