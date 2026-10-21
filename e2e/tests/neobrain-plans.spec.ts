import { test, expect } from "@playwright/test";

test("plans → login?next → редирект на plans после входа", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/plans", { waitUntil: "networkidle" });
  const btn = page.locator('a[data-ym-goal="pay_start"][href*="next="]').first();
  await expect(btn).toHaveAttribute("href", "/neobrain/login?next=/neobrain/plans");
  await btn.click();
  await page.waitForLoadState("networkidle");
  expect(page.url()).toContain("/neobrain/login?next=/neobrain/plans");
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' })
  );
  await page.fill('#loginForm input[name="email"]', "demo@neobrain.site");
  await page.fill('#loginForm input[name="password"]', "test");
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL("**/neobrain/plans", { timeout: 8000 });
  expect(page.url()).toContain("/neobrain/plans");
  await ctx.close();
});

test("open redirect защищён: //evil.com → никогда не переходит на host evil.com", async ({ browser }) => {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const hosts: string[] = [];
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) {
      try { hosts.push(new URL(f.url()).host); } catch { /* about:blank */ }
    }
  });

  await page.goto("https://neobrain.site/neobrain/login?next=//evil.com", { waitUntil: "networkidle" });
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' })
  );
  await page.fill('#loginForm input[name="email"]', "demo@neobrain.site");
  await page.fill('#loginForm input[name="password"]', "test");
  await page.click('#loginForm button[type="submit"]');
  await page.waitForTimeout(2000);

  // Ключевая проверка: НИ ОДНА навигация не шла на хост evil.com
  expect(hosts.every((h) => h !== "evil.com")).toBe(true);
  expect(new URL(page.url()).host).toBe("neobrain.site");
  await ctx.close();
});
