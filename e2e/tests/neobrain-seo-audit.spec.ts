import { test, expect } from "@playwright/test";

test("SEO-аудит: ввод URL → дашборд с оценкой и категориями", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("https://neobrain.site/neobrain/seo-tools", { waitUntil: "networkidle" });
  // Hero-блок
  await expect(page.locator("h1")).toContainText("Бесплатный SEO-аудит");
  // Вводим URL
  await page.fill("#quickUrl", "https://5mb2.ru/games/catalog");
  await page.click("#quickCheckBtn");
  // Ждём результат
  await page.waitForSelector(".seo-score-circle", { timeout: 15000 });
  // Скриншот для просмотра
  await page.screenshot({ path: "/tmp/seo-audit-dashboard.png", fullPage: true });

  // Проверяем структуру
  const score = await page.locator(".seo-score-num").innerText();
  const grade = await page.locator(".seo-score-text h3").innerText();
  const cats = await page.locator(".seo-cat").count();
  const issues = await page.locator(".seo-issue").count();
  console.log("📊 Результат:");
  console.log("  score:", score, "/ 100");
  console.log("  grade:", grade);
  console.log("  категорий:", cats);
  console.log("  issues:", issues);

  expect(cats).toBe(5);
  expect(parseInt(score)).toBeGreaterThan(0);
  expect(errors, "JS-ошибки:\n" + errors.join("\n")).toEqual([]);
  await ctx.close();
});

test("SEO-аудит: невалидный URL → graceful error", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/seo-tools", { waitUntil: "networkidle" });
  await page.fill("#quickUrl", "https://этого-сайта-точно-нет.ru");
  await page.click("#quickCheckBtn");
  await page.waitForTimeout(5000);
  const result = page.locator("#quickResult");
  await expect(result).toBeVisible();
  const text = await result.innerText();
  console.log("Ответ на невалидный URL:", text.slice(0, 200));
  // Должно быть либо error-сообщение, либо score=0
  expect(text.length).toBeGreaterThan(0);
  await ctx.close();
});
