import { test, expect } from "@playwright/test";

// Лендинг услуг (/neobrain/uslugi): форма заявки (#leadForm) и форма отзыва
// (#reviewForm). Проверяем клиентскую валидацию и реальную отправку заявки.
// Примечание: заявка создаёт реальную запись лида (с пометкой e2e), отзыв —
// НЕ отправляем (уходит в модерацию, засоряет продакшн-контент).

test.describe("uslugi-forms", () => {
  test("формы заявки и отзыва видны, есть выбор услуги и кнопки выбора", async ({ page }) => {
    await page.goto("/neobrain/uslugi");
    await expect(page.locator("#leadForm")).toBeVisible();
    await expect(page.locator("#reviewForm")).toBeVisible();
    await expect(page.locator("#leadService")).toBeVisible();
    // Кнопки быстрого выбора услуги (.lead-pick) присутствуют
    await expect(page.locator(".lead-pick").first()).toBeVisible();
  });

  test("валидация заявки: пустое обязательное поле не отправляет форму", async ({ page }) => {
    await page.goto("/neobrain/uslugi");
    await expect(page.locator("#leadForm")).toBeVisible();

    // Оставляем «Имя» пустым — HTML5 required блокирует отправку.
    await page.locator('#leadForm input[name="contact"]').fill("тест");
    await page.locator('#leadForm button[type="submit"]').click();

    await expect(page.locator("#leadMsg")).toHaveText("", { timeout: 5_000 });
    await expect(page.locator("#leadForm")).toBeVisible();
  });

  test("реальная отправка заявки возвращает подтверждение", async ({ page }) => {
    test.setTimeout(30_000);
    await page.goto("/neobrain/uslugi");
    await page.locator('#leadForm input[name="name"]').fill("E2E Тест");
    await page.locator('#leadForm input[name="contact"]').fill(`e2e-lead-${Date.now()}@example.com`);
    await page.locator('#leadForm select[name="service"]').selectOption("seo-audit");
    await page.locator('#leadForm textarea[name="message"]').fill("Тестовая заявка от E2E — можно удалить.");
    await page.locator('#leadForm button[type="submit"]').click();

    await expect(page.locator("#leadMsg")).toContainText("Спасибо", { timeout: 15_000 });
  });
});
