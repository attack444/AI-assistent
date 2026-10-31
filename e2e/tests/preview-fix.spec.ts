import { test, expect } from "@playwright/test";

// Проверка: (1) черновик проекта приватный (аноним → 404, владелец → 200),
// (2) превью черновика открывается через /p/<id>/, (3) ссылка на удалённый
// проект не оставляет IDE с белым превью — открывается доступный проект.
// Живой тест, без вызовов модели; запускается вручную с PREVIEW_* кредами.
test("черновик приватный, превью работает, удалённый проект не ломает IDE", async ({ page }) => {
  const email = process.env.PREVIEW_EMAIL;
  const pw = process.env.PREVIEW_PW;
  const project = process.env.PREVIEW_PROJECT;
  const deleted = process.env.PREVIEW_DELETED || "95962633-4d8b-4a7c-a813-031620930f2b";
  test.skip(!email || !pw || !project, "нужны PREVIEW_EMAIL / PREVIEW_PW / PREVIEW_PROJECT");

  // 1. Аноним не должен видеть файлы черновика.
  const anon = await page.request.get(`/p/${project}/index.html`);
  console.log("anon /p status:", anon.status());
  expect(anon.status()).toBe(404);

  // 2. Логин владельца.
  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill(email!);
  await page.locator('#loginForm input[name="password"]').fill(pw!);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20_000 });

  // 3. Владелец видит свой черновик.
  const owner = await page.request.get(`/p/${project}/index.html`);
  console.log("owner /p status:", owner.status());
  expect(owner.status()).toBe(200);

  // 4. Ссылка на удалённый проект: URL правится на доступный, IDE живая.
  await page.goto(`/neobrain/chat?project=${deleted}`);
  await page.waitForFunction(
    (id) => location.search.includes("project=" + id),
    project,
    { timeout: 20_000 }
  ).catch(() => {});
  await expect(page.locator("#ideFilesTree .ide-file-item").first()).toBeVisible({ timeout: 20_000 });

  const frame = page.locator("#idePreviewFrame");
  await expect(frame).toBeVisible({ timeout: 20_000 });
  const src = await frame.getAttribute("src");
  console.log("preview src:", src);
  expect(src).toContain(`/p/${project}/`);

  const h1 = page.frameLocator("#idePreviewFrame").locator("h1").first();
  await expect(h1).toBeVisible({ timeout: 20_000 });
  console.log("preview h1:", (await h1.textContent())?.trim());

  await page.screenshot({ path: "../docs/audit-shots/preview-fixed.png", fullPage: false });
});
