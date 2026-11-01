const { chromium } = require("@playwright/test");
const path = require("path");
const os = require("os");
const fs = require("fs");

const BASE = "https://neobrain.site";
const email = `profile-${Date.now()}@example.com`;
const password = "TestPass123!";
const out = path.join(os.tmpdir(), "neobrain-profile-check");

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 130)); });

  await page.goto(BASE + "/neobrain/login", { waitUntil: "domcontentloaded" });
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator('#registerForm input[name="displayName"]').fill("Профиль Тест");
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(password);
  await page.locator('#registerForm input[name="consent"]').check();
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForTimeout(2500);
  await page.locator("[data-close-new-project]").click().catch(() => {});

  await page.goto(BASE + "/neobrain/profile", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, "profile.png"), fullPage: true });
  const m = await page.evaluate(() => { const d = document.documentElement; return { overflow: Math.max(0, d.scrollWidth - d.clientWidth), title: document.title, tabs: document.querySelectorAll("[data-profile-tab]").length, save: !!document.querySelector("#pfSaveAll"), theme: document.documentElement.getAttribute("data-theme") }; });
  console.log("PROFILE", JSON.stringify(m));

  await page.locator("#pfDisplayName").fill("Вячеслав Тестов");
  await page.locator("#pfSaveAll").click();
  await page.waitForTimeout(900);
  console.log("SAVE_MSG", await page.locator("#pfSaveMsg").innerText());
  console.log("ASIDE_NAME", await page.locator("#pfAsideName").innerText());

  await page.locator("#pf2faBtn").click();
  await page.waitForTimeout(200);
  console.log("2FA_VISIBLE", await page.locator("#pf2faModal").isVisible());
  await page.keyboard.press("Escape");

  await page.locator("[data-profile-tab=\"security\"]").click();
  await page.waitForTimeout(400);
  console.log("SECURITY_ACTIVE", await page.locator("#profileSecurity").isVisible());

  await page.goto(BASE + "/neobrain/balance", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, "balance.png"), fullPage: true });
  const b = await page.evaluate(() => { const d = document.documentElement; return { overflow: Math.max(0, d.scrollWidth - d.clientWidth), title: document.title, amount: document.querySelector("#balanceTopupAmount")?.value, tabs: document.querySelectorAll("[data-balance-tab]").length }; });
  console.log("BALANCE", JSON.stringify(b));
  await page.locator('[data-balance-topup="1000"]').click();
  console.log("QUICK_AMOUNT", await page.locator("#balanceTopupAmount").inputValue());
  await page.locator('[data-balance-tab="usage"]').click();
  await page.waitForTimeout(200);
  console.log("USAGE_VISIBLE", await page.locator("#balanceUsage").isVisible());

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, url] of [["profile-mobile", "/neobrain/profile"], ["balance-mobile", "/neobrain/balance"]]) {
    await page.goto(BASE + url, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    const mm = await page.evaluate(() => { const d = document.documentElement; return { overflow: Math.max(0, d.scrollWidth - d.clientWidth), sw: d.scrollWidth, cw: d.clientWidth }; });
    console.log(name, JSON.stringify(mm));
    await page.screenshot({ path: path.join(out, name + ".png"), fullPage: true });
  }
  console.log("EMAIL", email, "OUT", out, "ERRORS", JSON.stringify(errs.slice(0, 8)));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
