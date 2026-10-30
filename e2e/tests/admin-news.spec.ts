import { test, expect } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";

// Критический путь администратора: вход в CMS → добавление новости для
// 5mb2.ru → публикация через очередь (worker) → новость реально появляется
// на игровом сайте.
//
// Использует прод-админа (креды — из E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD).
// neobrain/scripts/seed.js) — прогон предполагает, что seed уже применён на
// целевом окружении.

test("админ публикует новость и она появляется на 5mb2.ru", async ({ page }) => {
  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill(ADMIN_EMAIL);
  await page.locator('#loginForm input[name="password"]').fill(ADMIN_PASSWORD);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15_000 });

  await page.goto("/neobrain/admin/cms");
  await expect(page.locator("#releaseForm")).toBeVisible();

  const marker = `E2E news ${Date.now()}`;
  await page.locator('#releaseForm input[name="gameSlug"]').fill("pixel-quest");
  await page.locator('#releaseForm select[name="kind"]').selectOption("news");
  await page.locator('#releaseForm input[name="title"]').fill(marker);
  await page.locator('#releaseForm textarea[name="body"]').fill("Тестовая новость от Playwright E2E.");
  await page.locator('#releaseForm button[type="submit"]').click();

  await expect(page.locator("#releaseMsg")).toContainText("создан", { timeout: 10_000 });

  // Публикуем самый свежий черновик с нашим заголовком через очередь worker.
  const draftCard = page.locator(".list .card", { hasText: marker }).first();
  await expect(draftCard).toBeVisible({ timeout: 10_000 });
  await draftCard.locator("button", { hasText: "Опубликовать" }).click();

  // worker обрабатывает очередь асинхронно — ждём, пока карточка
  // перестанет показывать кнопку «Опубликовать» (т.е. published=true).
  await expect(draftCard.locator("button", { hasText: "Опубликовать" })).toHaveCount(0, { timeout: 15_000 });

  // Реальная проверка: заходим на живой игровой сайт и видим новость там,
  // а не просто верим статусу в админке.
  await page.goto("/games/blog");
  await expect(page.locator("article.feed-card", { hasText: marker })).toBeVisible({ timeout: 10_000 });
});
