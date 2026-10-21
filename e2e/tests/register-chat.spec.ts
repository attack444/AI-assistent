import { test, expect } from "@playwright/test";

// Критический путь клиента NeoBrain: регистрация → кабинет → чат с
// AI-агентом → реальный ответ модели.
//
// ВАЖНО (честно, без фейков): оплата подписки здесь НЕ имитируется — на
// момент написания теста платёжный шлюз не подключён (провайдер не выбран),
// поэтому "оплата" не является настоящим шагом продукта и тест её не
// изображает. Free-тариф уже даёт доступ к чату (100 ₽ пробного баланса на
// регистрации), так что путь до реального ответа AI проверяется полностью
// реальными действиями — не заглушками.
//
// Тест создаёт настоящий аккаунт на реальном сайте — используй уникальный
// email на каждый прогон (иначе будет "пользователь уже существует").

test("клиент регистрируется и получает реальный ответ AI-агента в чате", async ({ page }) => {
  // Тест требует РЕАЛЬНОГО ответа AI → нужен пополненный баланс DeepSeek.
  // Пока баланс пуст, на /neobrain/chat висит баннер "ИИ временно недоступен",
  // поле #instruction заблокировано (disabled) → Playwright не может его заполнить.
  // Запуск: AI_BALANCE_OK=1 npx playwright test tests/register-chat.spec.ts
  test.skip(!process.env.AI_BALANCE_OK, "Требует пополненного баланса DeepSeek (AI_BALANCE_OK=1)");
  const email = `e2e-${Date.now()}@example.com`;
  const password = "TestPass123!";

  await page.goto("/neobrain/login");
  await page.locator('[data-auth-tab="register"]').click();
  await expect(page.locator("#registerForm")).toBeVisible();

  await page.locator('#registerForm input[name="displayName"]').fill("E2E Test");
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(password);
  await page.locator('#registerForm button[type="submit"]').click();

  // auth.js делает location.href="/neobrain/cabinet" при успехе.
  await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15_000 });
  await expect(page.locator("h1")).toContainText("Личный кабинет");

  // Реальный баланс на пробу — подтверждает, что аккаунт реально создан в БД,
  // а не просто "успешный" ответ формы.
  // Strict mode: «Баланс» встречается в нескольких карточках (баланс + тариф).
  // Берём первую — она про баланс, остальные — про тарифы.
  await expect(page.locator(".card:has-text('Баланс') .price").first()).toBeVisible();

  await page.goto("/neobrain/chat");
  await page.locator("#instruction").fill("Ответь одним словом: сколько будет 2+2?");
  await page.locator("#runBtn").click();

  // Ждём реальный потоковый ответ модели (не мгновенный — модель отвечает
  // по-настоящему, через SSE). Сейчас мета ("модель · N/M токенов · N ₽")
  // рендерится инлайн в последнем AI-пузыре (класс .agent-msg-meta), а сам
  // ответ — в #agentMessages. Старые селекторы #answerMeta/#answerText
  // убраны из фронтенда вместе с редизайном чата.
  const lastAi = page.locator("#agentMessages .agent-msg-ai").last();
  await expect(lastAi.locator(".agent-msg-meta")).toContainText("токенов", { timeout: 90_000 });
  const answerText = await lastAi.textContent();
  expect(answerText?.trim().length).toBeGreaterThan(0);
});
