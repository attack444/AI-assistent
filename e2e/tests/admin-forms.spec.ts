import { test, expect } from "@playwright/test";

// Админка NeoBrain (/neobrain/admin/*): вход под админом и проверка, что все
// разделы открываются и их формы/элементы управления на месте. Данные не
// создаём (это уже покрыто admin-news.spec.ts для #releaseForm).

test("админка: все разделы открываются, формы и кнопки на месте", async ({ page }) => {
  test.setTimeout(120_000);

  // Вход под админом
  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill("admin@neobrain.local");
  await page.locator('#loginForm input[name="password"]').fill("password123");
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15_000 });
  // Меню админа появилось
  await expect(page.locator("details.admin-menu")).toBeVisible();

  // Дашборд /neobrain/admin
  const dash = await page.goto("/neobrain/admin");
  expect(dash?.status()).toBe(200);
  await expect(page.locator("body")).not.toContainText("Internal Server Error");

  // CMS: все три формы
  await page.goto("/neobrain/admin/cms");
  await expect(page.locator("#gameForm")).toBeVisible();
  await expect(page.locator("#releaseForm")).toBeVisible();
  await expect(page.locator("#pageForm")).toBeVisible();

  // Поддержка: форма FAQ
  await page.goto("/neobrain/admin/support");
  await expect(page.locator("#faqForm")).toBeVisible();
  await expect(page.locator('#faqForm input[name="question"]')).toBeVisible();

  // Подписки: выдача тарифа
  await page.goto("/neobrain/admin/subscriptions");
  await expect(page.locator("#grantEmail")).toBeVisible();
  await expect(page.locator("#grantBtn")).toBeVisible();

  // Заявки
  await page.goto("/neobrain/admin/leads");
  await expect(page.locator("#leadsBox")).toBeVisible();

  // Отзывы
  await page.goto("/neobrain/admin/reviews");
  await expect(page.locator("#reviewsBox")).toBeVisible();

  // VPS
  await page.goto("/neobrain/admin/vps");
  await expect(page.locator("#resBox")).toBeVisible();

  // Биллинг: в админке billing — это дашборд /neobrain/admin (routes/admin.js
  // рендерит views/admin/billing.ejs с title «Дашборд расходов»), он уже проверен
  // выше. Отдельный маршрут-алиас /neobrain/admin/billing не зарегистрирован —
  // это не баг, меню на него не ссылается. Дополнительно проверяем работающий
  // API /api/admin/billing из сессии админа (CSRF-токен берём из куки csrf,
  // как это делает admin/billing.js).
  const billingApi = await page.evaluate(async () => {
    const csrf = document.cookie.match(/(?:^|;\s*)csrf=([^;]+)/)?.[1] || "";
    const r = await fetch("/api/admin/billing", { headers: { "X-CSRF-Token": csrf } });
    let body: unknown = null;
    try {
      body = await r.json();
    } catch {
      /* не JSON — не страшно, смотрим только статус */
    }
    return { status: r.status, body };
  });
  expect(billingApi.status).toBe(200);
  expect(billingApi.body).not.toBeNull();
});
