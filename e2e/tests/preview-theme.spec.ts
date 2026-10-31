import { test, expect } from "@playwright/test";

// Проверка темы и чистоты превью на реальном опубликованном проекте:
// - плашка «создан ИИ» и виджет-консультант вычищаются;
// - страница без своих стилей («ZIP OK») окрашивается в тему IDE;
// - переключение темы применяется к превью;
// - битая ссылка ?project= редиректится на доступный проект.
// Живой тест без вызовов модели.
test("превью в тоне темы и без артефактов деплоя", async ({ page }) => {
  const email = process.env.PREVIEW_EMAIL;
  const pw = process.env.PREVIEW_PW;
  const myProject = process.env.PREVIEW_PROJECT;
  const publicProject = process.env.PREVIEW_PUBLIC_PROJECT || "95962633-d4b8-4a7c-a813-031820930f2b";
  test.skip(!email || !pw, "нужны PREVIEW_EMAIL / PREVIEW_PW");

  await page.goto("/neobrain/login");
  await page.locator('#loginForm input[name="email"]').fill(email!);
  await page.locator('#loginForm input[name="password"]').fill(pw!);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20_000 });

  // Cookie-баннер перекрывает скриншот превью — закрываем, если он есть.
  const cookieAccept = page.locator('button:has-text("Принять")').first();
  if (await cookieAccept.isVisible().catch(() => false)) await cookieAccept.click();

  // Битая ссылка: сервер должен увести на доступный проект.
  const bad = "95962633-4d8b-4a7c-a813-031620930f2b";
  await page.goto(`/neobrain/chat?project=${bad}`);
  await page.waitForURL(new RegExp(`/neobrain/chat\\?project=(?!${bad})`), { timeout: 20_000 });
  console.log("bad link ->", page.url());
  expect(page.url()).not.toContain(bad);

  // Принудительно открываем опубликованный тестовый проект в превью.
  // ?preview=1 — серверная чистка артефактов + тема IDE.
  await page.evaluate((id) => {
    document.documentElement.setAttribute("data-theme", "nb-dark");
    const f = document.getElementById("idePreviewFrame");
    f.hidden = false;
    f.style.display = "block";
    f.src = "/p/" + id + "/?preview=1&theme=dark";
    // Подписи шапки превью — про этот же проект (в тесте открыт чужой публичный).
    const title = document.getElementById("idePreviewProjectTitle");
    if (title) title.innerHTML = '<span>📁 My New Project Test</span>';
    const url = document.getElementById("idePreviewUrl");
    if (url) url.textContent = "/p/" + id + "/";
  }, publicProject);
  await page.waitForTimeout(400);

  const frame = page.frameLocator("#idePreviewFrame");
  await expect(frame.locator("body")).toBeVisible({ timeout: 20_000 });
  const bodyText = (await frame.locator("body").innerText()).replace(/\s+/g, " ");
  console.log("preview text:", bodyText.slice(0, 120));
  expect(bodyText).not.toContain("Попробовать бесплатно");
  expect(bodyText).not.toContain("создан ИИ");
  expect(bodyText).not.toContain("ZIP OK");

  const widgets = await frame.locator("#neobrain-widget-host").count();
  expect(widgets).toBe(0);

  const dark = await frame.locator("html").evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    themed: !!document.getElementById("nb-preview-theme"),
    color: getComputedStyle(el).color,
  }));
  console.log("dark:", JSON.stringify(dark));
  expect(dark.themed).toBe(true);
  expect(dark.bg).toBe("rgb(9, 9, 11)");

  await page.locator(".ide-preview").screenshot({ path: "../docs/audit-shots/preview-theme-dark.png" });

  // Переключаем тему IDE — превью должно перекраситься.
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "nb-light"));
  await page.waitForTimeout(900);
  const light = await frame.locator("html").evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    themed: !!document.getElementById("nb-preview-theme"),
  }));
  console.log("light:", JSON.stringify(light));
  expect(light.themed).toBe(true);
  expect(light.bg).toBe("rgb(248, 250, 252)");

  await page.locator(".ide-preview").screenshot({ path: "../docs/audit-shots/preview-theme-light.png" });
});
