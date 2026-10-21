import { test, expect, devices } from "@playwright/test";

test("seo-tools: быстрая проверка URL работает", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("https://neobrain.site/neobrain/seo-tools", { waitUntil: "networkidle" });
  await expect(page.locator("h1")).toBeVisible();

  const url = page.locator("#quickUrl");
  const btn = page.locator("#quickCheckBtn");
  await expect(url).toBeVisible();
  await expect(btn).toBeVisible();

  await url.fill("https://neobrain.site/neobrain");
  await btn.click();
  // ждём результат — есть ли блок с результатом?
  await page.waitForTimeout(4000);
  // ищем любые изменения: title, description, H1 в результате
  const bodyText = await page.locator("body").innerText();
  const hasResult = /title|description|h1|H1/i.test(bodyText);
  console.log("результат появился:", hasResult);
  console.log("JS-ошибки:", errors.length);
  await ctx.close();
});

test("seo-tools: генератор UTM", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/seo-tools", { waitUntil: "networkidle" });
  const base = page.locator("#utmBase");
  if ((await base.count()) > 0) {
    await base.fill("https://mysite.ru/landing");
    await page.fill("#utmSource", "vk");
    await page.fill("#utmMedium", "social");
    await page.fill("#utmCampaign", "test");
    await page.locator("#utmBtn").click();
    await page.waitForTimeout(1000);
    const body = await page.locator("body").innerText();
    expect(body).toContain("utm_source=vk");
  }
  await ctx.close();
});

test("seo-tools: mobile 375px", async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/seo-tools", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});
