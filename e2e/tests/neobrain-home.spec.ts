import { test, expect, devices } from "@playwright/test";

test("NeoBrain главная: якорь, FAQ, мобильный вид", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await page.goto("https://neobrain.site/neobrain", { waitUntil: "networkidle" });

  // h1 + lead
  await expect(page.locator("h1")).toContainText("ИИ-агент");
  await expect(page.locator("p.lead").first()).toBeVisible();

  // якорь #how-it-works существует
  const anchor = await page.locator("#how-it-works").count();
  expect(anchor).toBeGreaterThan(0);

  // клик по CTA "Посмотреть, как это работает" → скролл к якорю
  const before = await page.evaluate(() => window.scrollY);
  await page.locator('a[href="#how-it-works"]').first().click();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => window.scrollY);
  expect(after).toBeGreaterThan(before);

  // FAQ: details/summary
  const details = page.locator("details");
  if ((await details.count()) > 0) {
    await details.first().locator("summary").click();
    await expect(details.first()).toHaveAttribute("open", "");
  }

  expect(errors, "JS-ошибки:\n" + errors.join("\n")).toEqual([]);
  await ctx.close();
});

test("NeoBrain главная: мобильный 375px", async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain", { waitUntil: "networkidle" });
  // нет горизонтального скролла
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  // h1 видим
  await expect(page.locator("h1")).toBeVisible();
  await ctx.close();
});
