import { test, expect } from "@playwright/test";

// Форма отзыва на /games/about: пустое состояние списка + успешная отправка.
// Отзыв создаётся в БД и попадает в админку на модерацию — это ожидаемое поведение.
test.describe("5mb2 /games/about — форма отзыва", () => {
  test("список отзывов загружается (пустое состояние)", async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    await page.goto("https://5mb2.ru/games/about", { waitUntil: "networkidle" });
    const list = page.locator("#reviewsList");
    await expect(list).toBeVisible();
    // либо пусто, либо карточки
    const text = (await list.innerText()).trim();
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain("Загрузка отзывов");
    await ctx.close();
  });

  test("отправка формы: honeypot + success-сообщение", async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    await page.goto("https://5mb2.ru/games/about", { waitUntil: "networkidle" });

    const uniq = `E2E ${Date.now()}`;
    await page.fill('#reviewForm input[name="name"]', uniq);
    await page.selectOption('#reviewForm select[name="rating"]', "5");
    await page.fill('#reviewForm textarea[name="text"]', `Тестовый отзыв (${uniq}) — можно удалить.`);
    // honeypot пустой — бот бы заполнил
    await page.click('#reviewForm button[type="submit"]');

    const msg = page.locator("#reviewMsg");
    await expect(msg).toContainText(/Спасибо|модерац|успешн|отправлен/i, { timeout: 10000 });

    // поля очищены после успеха
    await expect(page.locator('#reviewForm input[name="name"]')).toHaveValue("");
    await ctx.close();
  });
});
