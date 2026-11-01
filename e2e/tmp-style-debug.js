const { chromium } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([{ name: "nb_theme_neobrain", value: "light", domain: "neobrain.site", path: "/" }]);
  const page = await ctx.newPage();
  await page.goto("https://neobrain.site/neobrain/login", { waitUntil: "domcontentloaded" });
  await page.locator('#loginForm input[name="email"]').fill("profile-1793548901878@example.com");
  await page.locator('#loginForm input[name="password"]').fill("TestPass123!");
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForTimeout(2000);
  await page.goto("https://neobrain.site/neobrain/profile", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(700);
  const d = await page.evaluate(() => {
    const info = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const s = getComputedStyle(el);
      return { text: (el.innerText || el.value || "").slice(0, 30), display: s.display, color: s.color, bg: s.backgroundColor, border: s.borderColor, visibility: s.visibility, opacity: s.opacity, width: s.width, height: s.height };
    };
    return {
      tabs: Array.from(document.querySelectorAll("[data-profile-tab]")).map((e) => info("[data-profile-tab]")),
      tabEls: Array.from(document.querySelectorAll("[data-profile-tab]")).map((e) => ({ text: e.innerText, cls: e.className, rect: e.getBoundingClientRect().toJSON() })),
      name: info("#pfDisplayName"), workspace: info("#pfWorkspace"), email: info("#pfEmail"), phone: info("#pfPhone"),
      theme: info("#pfTheme"), lang: info("#pfLanguage"),
    };
  });
  console.log(JSON.stringify(d, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
