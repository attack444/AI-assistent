import { test, expect } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "https://neobrain.site";

test("справка гостя: статьи, поиск и мобильная вёрстка", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 900 });
  const resp = await page.goto(`${baseURL}/help`, { waitUntil: "domcontentloaded" });
  expect(resp?.status()).toBe(200);
  await expect(page.locator("h1")).toContainText("Справка");
  expect(await page.locator("[data-help-article]").count()).toBeGreaterThanOrEqual(12);
  expect(await page.locator("[data-help-card]").count()).toBe(6);

  await page.fill("#helpSearch", "diff");
  await expect(page.locator("#helpArticlesCount")).toContainText("из");
  expect(await page.locator("[data-help-article]:visible").count()).toBeGreaterThan(0);
  await expect(page.locator("#helpEmpty")).toBeHidden();

  await page.fill("#helpSearch", "zzzz-no-result");
  await expect(page.locator("#helpEmpty")).toBeVisible();
  expect(await page.locator("[data-help-article]:visible").count()).toBe(0);

  await page.fill("#helpSearch", "");
  await expect(page.locator("#helpArticlesCount")).toContainText("13");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  expect(errors).toEqual([]);
});

test("статья справки открывается гостю без app-shell", async ({ page }) => {
  const resp = await page.goto(`${baseURL}/help/first-project`, { waitUntil: "domcontentloaded" });
  expect(resp?.status()).toBe(200);
  await expect(page.locator("h1")).toContainText("первый проект");
  expect(await page.locator(".app-sidebar").count()).toBe(0);
});

test("старая статья про хостинг больше не существует", async ({ request }) => {
  const resp = await request.get(`${baseURL}/help/hosting-plans`);
  expect(resp.status()).toBe(404);
});
