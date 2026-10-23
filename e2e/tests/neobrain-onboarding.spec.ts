import { test, expect } from "@playwright/test";

// Онбординг (2026-10-23): новый юзер видит hero с 3 шагами в кабинете
// и большое пустое состояние в /projects. Опытный — CTA «Продолжить».

test("Новый юзер: hero в кабинете + большое пустое состояние в projects", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();

  const ts = Date.now();
  const email = `onboard-test-${ts}@example.com`;

  await page.goto("https://neobrain.site/neobrain/login", { waitUntil: "networkidle" });
  await page.click('button[data-auth-tab="register"]');

  await page.fill('#registerForm input[name="displayName"]', "Тест Онбординг");
  await page.fill('#registerForm input[name="email"]', email);
  await page.fill('#registerForm input[name="password"]', "TestPass123!");
  await page.check('#registerForm input[name="consent"]');
  await page.click('#registerForm button[type="submit"]');

  await page.waitForURL("**/neobrain/cabinet", { timeout: 15000 });

  const hero = page.locator(".onboarding-hero");
  await expect(hero).toBeVisible({ timeout: 5000 });
  await expect(hero).toContainText("Добро пожаловать в NeoBrain");
  await expect(hero).toContainText("Опишите сайт");
  await expect(hero).toContainText("Опубликуйте");

  const cta = hero.locator('a:has-text("Открыть ИИ-агента")');
  await expect(cta).toBeVisible();

  await page.goto("https://neobrain.site/neobrain/projects", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const projectsHtml = await page.locator("#projectList").innerHTML();
  expect(projectsHtml).toContain("У вас пока нет сайтов");
  expect(projectsHtml).toContain("Создать первый сайт");

  const createBtn = page.locator('a:has-text("Создать первый сайт")');
  await expect(createBtn).toBeVisible();
  const href = await createBtn.getAttribute("href");
  expect(href).toBe("/neobrain/chat");

  await ctx.close();
});

test("Опытный юзер (demo): CTA «Продолжить в ИИ-агенте», hero скрыт", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();

  await page.goto("https://neobrain.site/neobrain/login", { waitUntil: "networkidle" });
  await page.fill('#loginForm input[name="email"]', "demo@neobrain.site");
  await page.fill('#loginForm input[name="password"]', "password123");
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL("**/neobrain/cabinet", { timeout: 15000 });

  // Hero НЕ должен быть (у demo 4 проекта)
  expect(await page.locator(".onboarding-hero").count()).toBe(0);

  // CTA «Продолжить в ИИ-агенте» + «Мои сайты (N)»
  const continueBtn = page.locator('a:has-text("Продолжить в ИИ-агенте")');
  await expect(continueBtn).toBeVisible();
  const sitesBtn = page.locator('a:has-text("Мои сайты")');
  await expect(sitesBtn).toBeVisible();

  await ctx.close();
});
