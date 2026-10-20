import { test, expect } from "@playwright/test";

// Полный цикл безопасности: регистрация → смена пароля (сначала с неверным
// текущим — ошибка, затем с верным — успех) → выход → вход со старым паролем
// (ошибка) → вход с новым паролем (успех).

test("смена пароля: неверный текущий отклоняется, верный — работает, старый пароль перестаёт действовать", async ({ page }) => {
  test.setTimeout(90_000);
  const email = `e2e-pw-${Date.now()}@example.com`;
  const p1 = "FirstPass123!";
  const p2 = "SecondPass456!";

  // Регистрация
  await page.goto("/neobrain/login");
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator('#registerForm input[name="displayName"]').fill("E2E Pw");
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(p1);
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15_000 });
  await expect(page.locator("#changePwForm")).toBeVisible();

  // Смена пароля с НЕВЕРНЫМ текущим → ошибка
  await page.locator('#changePwForm input[name="currentPassword"]').fill("WrongCurrent1!");
  await page.locator('#changePwForm input[name="newPassword"]').fill(p2);
  await page.locator('#changePwForm button[type="submit"]').click();
  const msg = page.locator("#changePwMsg");
  await expect(msg).not.toHaveText("", { timeout: 15_000 });
  expect(((await msg.textContent()) || "").toLowerCase()).not.toContain("изменён");

  // Смена пароля с ВЕРНЫМ текущим → успех
  await page.locator('#changePwForm input[name="currentPassword"]').fill(p1);
  await page.locator('#changePwForm input[name="newPassword"]').fill(p2);
  await page.locator('#changePwForm button[type="submit"]').click();
  await expect(msg).toContainText("изменён", { timeout: 15_000 });

  // Выход → главная
  await page.locator("#logoutBtn").click();
  await page.waitForURL(/\/neobrain(?:\/)?$/, { timeout: 15_000 });

  // Вход со СТАРЫМ паролем → ошибка (не уходим в кабинет)
  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill(email);
  await page.locator('#loginForm input[name="password"]').fill(p1);
  await page.locator('#loginForm button[type="submit"]').click();
  const loginMsg = page.locator("#loginMsg");
  await expect(loginMsg).not.toHaveText("", { timeout: 15_000 });
  await expect(page).toHaveURL(/\/neobrain\/login/);

  // Вход с НОВЫМ паролем → кабинет
  await page.locator('#loginForm input[name="password"]').fill(p2);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15_000 });
  await expect(page.locator("h1")).toContainText("Личный кабинет");
});
