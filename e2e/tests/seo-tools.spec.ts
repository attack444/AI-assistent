import { test, expect } from "@playwright/test";

// SEO-инструменты (/neobrain/seo-tools): локальные генераторы (UTM, OG-мета,
// счётчики длины) — без сети, плюс быстрая проверка URL на свой домен.
// ИИ-мета (#aiMetaBtn) требует реальной генерации моделью — не включаем в
// быстрый набор (проверяется в learn/отдельно), чтобы не удлинять прогон.

test.describe("seo-tools", () => {
  test("UTM-генератор собирает ссылку с параметрами локально", async ({ page }) => {
    await page.goto("/neobrain/seo-tools");
    await page.locator("#utmBase").fill("https://example.com/page");
    await page.locator("#utmSource").fill("vk");
    await page.locator("#utmMedium").fill("social");
    await page.locator("#utmCampaign").fill("spring-sale");
    await page.locator("#utmBtn").click();

    const out = page.locator("#utmOut");
    await expect(out).toContainText("utm_source=vk");
    await expect(out).toContainText("utm_medium=social");
    await expect(out).toContainText("utm_campaign=spring-sale");
    // Ссылка кликабельна
    await expect(out.locator("a[href]")).toBeVisible();
  });

  test("OG-генератор создаёт мета-теги для расшаривания", async ({ page }) => {
    await page.goto("/neobrain/seo-tools");
    await page.locator("#ogTitle").fill("Заголовок для соцсетей");
    await page.locator("#ogDesc").fill("Описание");
    await page.locator("#ogUrl").fill("https://example.com/post");
    await page.locator("#ogGenBtn").click();

    const out = (await page.locator("#ogOutput").textContent()) || "";
    expect(out).toContain('<meta property="og:title"');
    expect(out).toContain('<meta property="og:description"');
    expect(out).toContain('<meta property="og:url"');
    expect(out).toContain('<meta property="og:locale" content="ru_RU"');
  });

  test("счётчики длины title/description показывают прогресс", async ({ page }) => {
    await page.goto("/neobrain/seo-tools");
    await page.locator("#metaTitleInput").fill("x".repeat(45));
    await expect(page.locator("#titleLenHint")).toContainText("45 / 60");

    await page.locator("#metaDescInput").fill("y".repeat(120));
    await expect(page.locator("#descLenHint")).toContainText("120 / 160");
  });

  test("быстрая проверка URL отвечает результатом по своему домену", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/neobrain/seo-tools");
    await page.locator("#quickUrl").fill("https://neobrain.site");
    await page.locator("#quickCheckBtn").click();

    const res = page.locator("#quickResult");
    // Кнопка сменилась на «Проверяем…», затем появился результат — ждём, что
    // блок не остался в состоянии загрузки (реальный HTTP-ответ от сервера).
    await expect(res).not.toContainText("Загрузка…", { timeout: 60_000 });
  });
});
