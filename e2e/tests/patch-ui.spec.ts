import { test, expect } from "@playwright/test";

// Разовая UI-проверка п.1.4: после записи файла в чате появляется строка
// «📝 path · создан/изменён · размер». Не входит в постоянный набор e2e —
// запускается вручную с кредами тестового аккаунта (см. PATCH_UI_*).
// Каждый прогон создаёт новый файл (Date.now), поэтому тест можно повторять.
test("patch-строка аккуратно помещается в пузыре чата", async ({ page }) => {
  const email = process.env.PATCH_UI_EMAIL;
  const pw = process.env.PATCH_UI_PW;
  const project = process.env.PATCH_UI_PROJECT;
  test.skip(!email || !pw || !project, "нужны PATCH_UI_EMAIL / PATCH_UI_PW / PATCH_UI_PROJECT");

  const fname = `ui-patch-${Date.now()}.txt`;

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

  await page.locator("#instruction").fill(`Создай файл ${fname} с текстом ui`);
  await page.locator("#runBtn").click();

  const aiMsg = page.locator("#agentMessages .agent-msg-ai").last();
  const patch = page.locator("#agentMessages .agent-patch").last();
  await expect(patch).toBeVisible({ timeout: 90_000 });
  console.log("PATCH UI:", (await patch.textContent())?.replace(/\s+/g, " "));
  await expect(patch).toContainText(fname);
  await expect(patch).toContainText("создан");

  // Объективные метрики «помещается аккуратно»: сообщение не переполнено,
  // путь — одна строка с ellipsis, строка патча не выше двух строк.
  const metrics = await page.evaluate((name) => {
    const row = Array.from(document.querySelectorAll(".agent-patch")).find((r) =>
      r.textContent?.includes(name)
    );
    const msg = row?.closest(".agent-msg") as HTMLElement | null;
    const pathEl = row?.querySelector(".agent-patch-path") as HTMLElement | null;
    return {
      msgOverflowX: msg ? msg.scrollWidth - msg.clientWidth : null,
      pathHeight: pathEl ? pathEl.getBoundingClientRect().height : null,
      pathOverflowX: pathEl ? pathEl.scrollWidth - pathEl.clientWidth : null,
      rowHeight: row ? row.getBoundingClientRect().height : null,
    };
  }, fname);
  console.log("LAYOUT:", JSON.stringify(metrics));
  expect(metrics.msgOverflowX).not.toBeNull();
  expect(metrics.msgOverflowX!).toBeLessThanOrEqual(1);
  expect(metrics.pathHeight!).toBeLessThan(24);
  expect(metrics.rowHeight!).toBeLessThan(52);

  const meta = aiMsg.locator(".agent-msg-meta");
  await expect(meta).toContainText("файл", { timeout: 30_000 }).catch(() => {});

  await page.screenshot({ path: "../docs/audit-shots/patch-ui.png", fullPage: false });
  await aiMsg.screenshot({ path: "../docs/audit-shots/patch-ui-row.png" });
});
