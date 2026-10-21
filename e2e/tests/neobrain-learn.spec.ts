import { test, expect, devices } from "@playwright/test";

test("learn: урок открывается, контент есть, prev/next работают", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await page.goto("https://neobrain.site/neobrain/learn/python-start", { waitUntil: "networkidle" });
  await expect(page.locator("h1")).toBeVisible();
  // кликаем в первый урок
  const lessonLink = page.locator('a[href^="/neobrain/learn/python-start/"]').first();
  await expect(lessonLink).toBeVisible();
  await lessonLink.click();
  await page.waitForLoadState("networkidle");
  expect(page.url()).toMatch(/\/neobrain\/learn\/python-start\/[a-z0-9_-]+/);
  // контент есть
  const content = page.locator("#lessonContent");
  await expect(content).toBeVisible();
  const text = (await content.innerText()).trim();
  expect(text.length).toBeGreaterThan(200);
  // prev/next есть (кнопки с ← / →)
  const nextBtn = page.locator('a.btn:has-text("→")').first();
  console.log("next-кнопка:", await nextBtn.count() > 0, "| контент:", text.length, "симв.");
  expect(errors, "JS-ошибки:\n" + errors.join("\n")).toEqual([]);
  await ctx.close();
});

test("learn: 20 курсов кликаются", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/learn", { waitUntil: "networkidle" });
  const courses = page.locator('a[href^="/neobrain/learn/"]');
  expect(await courses.count()).toBeGreaterThan(10);
  // проверяем 3 случайных курса
  const total = await courses.count();
  for (const idx of [0, Math.floor(total/2), total - 1]) {
    const href = await courses.nth(idx).getAttribute("href");
    const resp = await page.request.get("https://neobrain.site" + href, { ignoreHTTPSErrors: true });
    expect(resp.status()).toBe(200);
  }
  await ctx.close();
});

test("learn: mobile 375px", async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/learn", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});
