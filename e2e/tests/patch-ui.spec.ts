import { test, expect } from "@playwright/test";

// Разовая UI-проверка п.1.4: после записи файла в чате появляется строка
// «📝 path · создан/изменён · размер». Не входит в постоянный набор e2e —
// запускается вручную с кредами тестового аккаунта (см. PATCH_UI_*).
test("patch-строка видна в чате после создания файла", async ({ page }) => {
  const email = process.env.PATCH_UI_EMAIL;
  const pw = process.env.PATCH_UI_PW;
  const project = process.env.PATCH_UI_PROJECT;
  test.skip(!email || !pw || !project, "нужны PATCH_UI_EMAIL / PATCH_UI_PW / PATCH_UI_PROJECT");

  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill(email!);
  await page.locator('#loginForm input[name="password"]').fill(pw!);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20_000 });

  await page.goto(`/neobrain/chat?project=${encodeURIComponent(project!)}`);
  await page.waitForFunction(
    (id) => (window as any).attachedProjectId === id,
    project,
    { timeout: 15_000 }
  ).catch(() => {});

  await page.locator("#instruction").fill("Создай файл ui-patch.txt с текстом ui");
  await page.locator("#runBtn").click();

  const patch = page.locator("#agentMessages .agent-patch").last();
  await expect(patch).toBeVisible({ timeout: 90_000 });
  console.log("PATCH UI:", (await patch.textContent())?.replace(/\s+/g, " "));
  await expect(patch).toContainText("ui-patch.txt");
  await expect(patch).toContainText("создан");

  const meta = page.locator("#agentMessages .agent-msg-ai .agent-msg-meta").last();
  await expect(meta).toContainText("файл", { timeout: 30_000 }).catch(() => {});

  await page.screenshot({ path: "../docs/audit-shots/patch-ui.png", fullPage: false });
});
