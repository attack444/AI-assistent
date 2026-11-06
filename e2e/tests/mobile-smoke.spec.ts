import { test, expect } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";

// Мобильные смоук-тесты: критичные пути (навигация, формы, регистрация)
// на мобильных viewport — iPhone 13 и Pixel 7. AI-чат на мобильных не гоняем
// (долго): проверяем доступность формы чата, а не полный ответ.
// Эмуляция на базе Chromium (на сервере установлен только chromium): задаём
// viewport/isMobile/hasTouch/UA вручную, без devices["iPhone 13"], т.к. тот
// подтягивает defaultBrowserType: 'webkit', который недоступен.

async function expectNoHorizontalScroll(page: import("@playwright/test").Page) {
  const hasHScroll = await page.evaluate(() => {
    return document.documentElement.scrollWidth - document.documentElement.clientWidth > 2;
  });
  expect(hasHScroll, "страница не должна иметь горизонтального скролла").toBe(false);
}

function runMobileTests(deviceLabel: string) {
  test.describe(`mobile: ${deviceLabel}`, () => {
    test("бургер-меню открывает навигацию, нет горизонтального скролла на главной", async ({ page }) => {
      await page.goto("/neobrain");
      await expectNoHorizontalScroll(page);

      const toggle = page.locator("#navToggle");
      await expect(toggle).toBeVisible();
      await toggle.click();
      await expect(page.locator("#topbarMenu")).toBeVisible();
      await expect(page.locator("#topbarMenu a[href='/neobrain/ide']")).toBeVisible();
    });

    test("регистрация проходит на телефоне и ведёт в кабинет", async ({ page }) => {
      await page.goto("/neobrain/login");
      await page.locator('[data-auth-tab="register"]').click();
      await expect(page.locator("#registerForm")).toBeVisible();
      await expectNoHorizontalScroll(page);

      const email = `e2e-mob-${deviceLabel}-${Date.now()}@example.com`;
      await page.locator('#registerForm input[name="displayName"]').fill(`E2E ${deviceLabel}`);
      await page.locator('#registerForm input[name="email"]').fill(email);
      await page.locator('#registerForm input[name="password"]').fill("MobilePass123!");
      if (await page.locator('#registerForm input[name="consent"]').count()) {
        await page.check('#registerForm input[name="consent"]');
      }
      await page.locator('#registerForm button[type="submit"]').click();
      await page.waitForURL(/\/neobrain\/(onboarding|dashboard|cabinet)/, { timeout: 20_000 });
      await expect(page.locator("#logoutBtn")).toBeVisible();
    });

    test("SEO-инструменты и форма чата доступны на телефоне", async ({ page }) => {
      await page.goto("/neobrain/seo-tools");
      // Инструменты свёрнуты в <details>, чтобы не отвлекать от аудита.
      await page.locator("summary:has-text(\"Дополнительные инструменты\")").click();
      await page.locator("#utmBase").fill("https://example.com");
      await page.locator("#utmSource").fill("mob");
      await page.locator("#utmBtn").click();
      await expect(page.locator("#utmOut")).toContainText("utm_source=mob");
      await expectNoHorizontalScroll(page);

      // IDE доступен только после входа — логинимся сидовым админом.
      await page.goto("/neobrain/login");
      await page.fill('#loginForm input[name="email"]', ADMIN_EMAIL);
      await page.fill('#loginForm input[name="password"]', ADMIN_PASSWORD);
      await page.click('#loginForm button[type="submit"]');
      await page.waitForURL(/\/neobrain\/(onboarding|dashboard|cabinet)/, { timeout: 20_000 });

      await page.goto("/neobrain/ide");
      await expect(page.locator("#ideAssistantInput")).toBeVisible();
      await expect(page.locator("#ideAssistantSend")).toBeVisible();
    });
  });
}

test.describe("mobile: iPhone 13", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  });
  runMobileTests("iPhone13");
});

test.describe("mobile: Pixel 7", () => {
  test.use({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  });
  runMobileTests("Pixel7");
});
