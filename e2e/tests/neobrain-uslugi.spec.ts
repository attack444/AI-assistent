import { test, expect, devices } from "@playwright/test";

test("uslugi: FAQ-аккордеон (.faq-item)", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/uslugi", { waitUntil: "networkidle" });
  const faqs = page.locator("details.faq-item");
  expect(await faqs.count()).toBeGreaterThan(0);
  const first = faqs.first();
  // закрыт по умолчанию
  expect(await first.getAttribute("open")).toBeNull();
  // клик по summary → открывается
  await first.locator("summary").click();
  expect(await first.getAttribute("open")).not.toBeNull();
  await ctx.close();
});

test("uslugi: форма заявки рендерится", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/uslugi", { waitUntil: "networkidle" });
  const form = page.locator("#leadForm");
  await expect(form).toBeVisible();
  await expect(form.locator('input[name="name"]')).toBeVisible();
  await expect(form.locator('input[name="contact"]')).toBeVisible();
  await expect(form.locator('select[name="service"]')).toBeVisible();
  await expect(form.locator('textarea[name="message"]')).toBeVisible();
  await expect(form.locator('button[type="submit"]')).toBeVisible();
  await ctx.close();
});

test("uslugi: mobile 375px", async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/uslugi", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});
