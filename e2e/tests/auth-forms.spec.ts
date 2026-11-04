import { test, expect } from "@playwright/test";

// Формы аутентификации: логин (ошибка/успех), восстановление пароля,
// клиентская валидация регистрации. Не создаёт лишних аккаунтов (кроме
// проверки успешного входа — использует e2e-аккаунт, созданный по месту).

test.describe("auth-forms", () => {
  test("логин с неверным паролем показывает ошибку и не редиректит", async ({ page }) => {
    await page.goto("/neobrain/login");
    await expect(page.locator("#loginForm")).toBeVisible();

    await page.locator('#loginForm input[name="email"]').fill(`e2e-nouser-${Date.now()}@example.com`);
    await page.locator('#loginForm input[name="password"]').fill("WrongPass123!");
    await page.locator('#loginForm button[type="submit"]').click();

    const msg = page.locator("#loginMsg");
    await expect(msg).not.toHaveText("", { timeout: 15_000 });
    const text = (await msg.textContent()) || "";
    expect(text.toLowerCase()).not.toContain("готово");
    // не ушли в кабинет
    await expect(page).toHaveURL(/\/neobrain\/login/);
  });

  test("форма восстановления пароля отвечает и не падает", async ({ page }) => {
    await page.goto("/neobrain/forgot-password");
    await expect(page.locator("#forgotForm")).toBeVisible();
    // На странице есть и «Вход» в шапке, и «← Ко входу» (2 ссылки) —
    // берём именно ссылку «назад», чтобы не ловить strict mode violation.
    await expect(page.locator(".auth-back")).toContainText("Ко входу");

    // Валидный по формату email (несуществующий) — сервер обязан ответить
    // (успехом-«если такой email зарегистрирован» или ошибкой), но не оставить
    // форму без реакции.
    await page.locator('#forgotForm input[name="email"]').fill(`e2e-nouser-${Date.now()}@example.com`);
    await page.locator('#forgotForm button[type="submit"]').click();
    const msg = page.locator("#forgotMsg");
    await expect(msg).not.toHaveText("", { timeout: 15_000 });
  });

  test("валидация регистрации: пустые обязательные поля не отправляют форму", async ({ page }) => {
    await page.goto("/neobrain/login");
    await page.locator('[data-auth-tab="register"]').click();
    await expect(page.locator("#registerForm")).toBeVisible();

    // Кликаем по пустой форме — HTML5 required не даёт уйти.
    await page.locator('#registerForm button[type="submit"]').click();
    await expect(page).toHaveURL(/\/neobrain\/login/);
    // Ни одно поле не заполнено — остаёмся на месте, редиректа в кабинет нет.
    await expect(page.locator("#registerForm")).toBeVisible();
  });

  test("успешный вход существующего аккаунта ведёт в кабинет", async ({ page }) => {
    // Создаём аккаунт по месту, затем разлогиниваемся и входим через #loginForm.
    const email = `e2e-login-${Date.now()}@example.com`;
    const password = "LoginPass123!";

    await page.goto("/neobrain/login");
    await page.locator('[data-auth-tab="register"]').click();
    await page.locator('#registerForm input[name="displayName"]').fill("E2E Login");
    await page.locator('#registerForm input[name="email"]').fill(email);
    await page.locator('#registerForm input[name="password"]').fill(password);
    // Согласие на обработку ПД обязательно (required в форме).
    if (await page.locator('#registerForm input[name="consent"]').count()) {
      await page.check('#registerForm input[name="consent"]');
    }
    await page.locator('#registerForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/(onboarding|dashboard|cabinet|ide)/, { timeout: 15_000 });

    // Выход — из профиля (в app-shell кнопка выхода в меню профиля).
    await page.goto("/neobrain/profile");
    await page.locator("#pfLogout").click();
    await page.waitForURL(/\/neobrain\/login/, { timeout: 15_000 });

    // Вход через форму логина
    await page.goto("/neobrain/login");
    await page.locator('#loginForm input[name="email"]').fill(email);
    await page.locator('#loginForm input[name="password"]').fill(password);
    await page.locator('#loginForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/(onboarding|dashboard|cabinet|ide)/, { timeout: 15_000 });
    await expect(page).toHaveURL(/\/neobrain\/(onboarding|dashboard|cabinet|ide)/);
  });
});
