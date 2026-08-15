import { test, expect } from "@playwright/test";

// Консоль /console — Next.js-приложение «AI Helper — панель сервера»
// (project/web, порт :3000, basePath /console, API через rewrite на
// 127.0.0.1:8502). Вход — по паролю панели (PANEL_PASSWORD из .env на VPS).
// Реальные страницы: /console, /console/login, /console/studio,
// /console/overview, /console/chat, /console/files, /console/health,
// /console/sites, /console/feedback.
// /console/ide и /console/admin в этой панели НЕ существуют (404).

// Реальный ASCII-пароль панели для success-проверки входа. Передаётся через
// env при запуске (например CONSOLE_PASSWORD=...), иначе success-тест
// пропускается (неверный пароль проверяется всегда).
const CONSOLE_PASSWORD = process.env.CONSOLE_PASSWORD || "";

test.describe("console (AI Helper панель сервера)", () => {
  test("главная /console отвечает 200 и не падает в 500", async ({ page }) => {
    const resp = await page.goto("/console");
    expect(resp?.status()).toBe(200);
    await expect(page.locator("body")).not.toContainText("Internal Server Error");
  });

  test("форма входа (Пароль сервера) на месте и отвечает на неверный пароль", async ({ page }) => {
    const resp = await page.goto("/console/login");
    expect(resp?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText("Пароль сервера");

    const passwordInput = page.locator('input[type="password"]');
    const submitBtn = page.getByRole("button", { name: "Войти" });
    await expect(passwordInput).toBeVisible();
    await expect(submitBtn).toBeVisible();

    // Неверный пароль — форма обязана дать ответ: появляется сообщение об ошибке,
    // остаёмся на /console/login, приложение живо (нет 500-страницы).
    await passwordInput.fill("wrong-panel-password-123");
    await submitBtn.click();
    await expect(page.locator(".error-banner")).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/console\/login/);
    await expect(page.locator("body")).not.toContainText("Internal Server Error");
  });

  test("вход с верным паролем ведёт в панель (/files)", async ({ page }) => {
    test.skip(!CONSOLE_PASSWORD, "CONSOLE_PASSWORD не задан — success-вход пропускается");

    await page.goto("/console/login");
    const passwordInput = page.locator('input[type="password"]');
    const submitBtn = page.getByRole("button", { name: "Войти" });
    await expect(passwordInput).toBeVisible();

    await passwordInput.fill(CONSOLE_PASSWORD);
    await submitBtn.click();
    // После успешного входа панель делает router.push("/files")
    await page.waitForURL(/\/console\/files/, { timeout: 15_000 });
    await expect(page.locator("body")).not.toContainText("Internal Server Error");
  });

  test("страницы панели отвечают 200 (studio, overview, health, chat, files, sites, feedback)", async ({ page }) => {
    const paths = [
      "/console/studio",
      "/console/overview",
      "/console/health",
      "/console/chat",
      "/console/files",
      "/console/sites",
      "/console/feedback",
    ];
    for (const p of paths) {
      const resp = await page.goto(p);
      expect(resp?.status(), `${p} -> HTTP ${resp?.status()}`).toBe(200);
      await expect(page.locator("body"), p).not.toContainText("Internal Server Error");
    }
  });

  test("несуществующие пути панели не роняют сервер (404, не 500)", async ({ page }) => {
    // /console/ide и /console/admin отсутствуют в этой панели — это 404, а не 500.
    for (const p of ["/console/ide", "/console/admin"]) {
      const resp = await page.goto(p);
      expect(resp?.status(), `${p} -> HTTP ${resp?.status()}`).toBe(404);
      await expect(page.locator("body"), p).not.toContainText("Internal Server Error");
    }
  });
});
