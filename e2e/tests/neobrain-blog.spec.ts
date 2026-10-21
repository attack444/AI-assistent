import { test, expect, devices } from "@playwright/test";

test("blog: 10 постов + переход в пост", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("https://neobrain.site/neobrain/blog", { waitUntil: "networkidle" });
  await expect(page.locator("h1")).toBeVisible();
  const posts = page.locator('a[href^="/neobrain/blog/"]');
  expect(await posts.count()).toBeGreaterThanOrEqual(10);
  // переходим в первый пост
  const first = posts.first();
  await first.click();
  await page.waitForLoadState("networkidle");
  expect(page.url()).toMatch(/\/neobrain\/blog\/[a-z0-9_-]+/);
  await expect(page.locator("h1")).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text.length).toBeGreaterThan(500);
  expect(errors, "JS-ошибки:\n" + errors.join("\n")).toEqual([]);
  await ctx.close();
});

test("blog: mobile 375px", async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/blog", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});
