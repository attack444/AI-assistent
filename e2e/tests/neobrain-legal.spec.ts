import { test, expect, devices } from "@playwright/test";

const SLUGS = ["oferta", "privacy", "refund", "requisites"];

for (const slug of SLUGS) {
  test(`neobrain legal /${slug}: рендер + дата`, async ({ browser }) => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    await page.goto(`https://neobrain.site/neobrain/${slug}`, { waitUntil: "networkidle" });
    await expect(page.locator("h1")).toBeVisible();
    const text = await page.locator("main").innerText();
    expect(text.length).toBeGreaterThan(200);
    expect(text).toContain("21.10.2026");
    expect(text).not.toMatch(/\bundefined\b/);
    await ctx.close();
  });
}

test("neobrain legal: mobile 375px", async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/oferta", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});
