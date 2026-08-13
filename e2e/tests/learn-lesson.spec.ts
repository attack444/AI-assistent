import { test, expect } from "@playwright/test";

// NeoBrain Learn: гость открывает урок, пишет код, проходит авто-проверку.
// Не требует входа — проверяем реальный путь практики в браузере.

test("гость проходит урок Python hello-print с авто-проверкой", async ({ page }) => {
  await page.goto("/neobrain/learn/python-start/hello-print", {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  });

  await expect(page.locator("#learnWorkspace")).toBeVisible();
  await expect(page.locator("#fileEditor")).toBeVisible();
  await expect(page.locator("#checkBtn")).toBeVisible();

  await page.locator("#fileEditor").fill("print(\"Привет, NeoBrain!\")");
  await page.locator("#checkBtn").click();

  await expect(page.locator(".learn-check-item.ok")).toContainText("выполнено", {
    timeout: 15_000,
  });
});

test("каталог обучения показывает треки и курсы", async ({ page }) => {
  await page.goto("/neobrain/learn");

  await expect(page.locator("h1")).toContainText("ИИ-наставник");
  await expect(page.locator(".learn-track, .cards .card").first()).toBeVisible();
  await expect(page.locator("a[href*='/neobrain/learn/python-start']")).toBeVisible();
});
