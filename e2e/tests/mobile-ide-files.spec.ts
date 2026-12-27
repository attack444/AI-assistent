import { test, expect } from "@playwright/test";

// Мобильный файловый проводник IDE: на ≤1000px проводник раньше был скрыт
// display:none без кнопки — мобильные пользователи не видели файлы вообще.
// Теперь кнопка «📁 Файлы» открывает проводник шторкой. Проверяем на живом проде.

async function expectNoHorizontalScroll(page: import("@playwright/test").Page) {
  const hasHScroll = await page.evaluate(() => {
    return document.documentElement.scrollWidth - document.documentElement.clientWidth > 2;
  });
  expect(hasHScroll, "нет горизонтального скролла").toBe(false);
}

test.describe("mobile: файловый проводник IDE", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  });

  test("кнопка «Файлы» открывает проводник шторкой, фон закрывает", async ({ page }) => {
    // Свежая регистрация (как в mobile-smoke).
    await page.goto("/neobrain/login");
    await page.locator('[data-auth-tab="register"]').click();
    const email = `e2e-idefiles-${Date.now()}@example.com`;
    await page.locator('#registerForm input[name="displayName"]').fill("E2E Files");
    await page.locator('#registerForm input[name="email"]').fill(email);
    await page.locator('#registerForm input[name="password"]').fill("FilesPass123!");
    if (await page.locator('#registerForm input[name="consent"]').count()) {
      await page.check('#registerForm input[name="consent"]');
    }
    await page.locator('#registerForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/(onboarding|dashboard|cabinet)/, { timeout: 20_000 });

    // Создаём проект и попадаем в IDE с выбранным проектом.
    await page.goto("/neobrain/projects");
    await page.locator("#openCreateModal").click();
    await page.locator('#projectForm input[name="name"]').fill("Мобильный тест");
    await page.locator('#projectForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/ide\?project=/, { timeout: 20_000 });

    // Кнопка «Файлы» видна, проводник изначально закрыт (за экраном).
    const toggle = page.locator("#ideFilesToggle");
    await expect(toggle).toBeVisible();
    await expectNoHorizontalScroll(page);
    expect(await page.locator("#ideExplorer").evaluate((el) => el.classList.contains("open"))).toBe(false);

    // Открываем — проводник выезжает, файловое дерево видно.
    await toggle.click();
    await expect(page.locator("#ideExplorer.open")).toBeVisible();
    await expect(page.locator("#ideFileTree")).toBeVisible();

    // Кнопка-таргет не меньше 40px по высоте.
    const box = await toggle.boundingBox();
    expect(box && box.height >= 40, "кнопка «Файлы» ≥ 40px").toBe(true);

    // Фон закрывает проводник.
    await page.locator("#ideExplorerBackdrop").click({ position: { x: 350, y: 400 } });
    await expect(page.locator("#ideExplorer")).not.toHaveClass(/open/);
  });
});
