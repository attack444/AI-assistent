const { chromium } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const BASE = "https://neobrain.site";
const email = `figma-${Date.now()}@example.com`;
const password = "TestPass123!";

(async () => {
  const shots = path.join("..", "docs", "audit-shots");
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 140)); });

  await page.goto(BASE + "/neobrain/login", { waitUntil: "domcontentloaded" });
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator('#registerForm input[name="displayName"]').fill("Вячеслав");
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(password);
  await page.locator('#registerForm input[name="consent"]').check();
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForTimeout(2500);
  await page.locator("[data-close-new-project]").click().catch(() => {});
  console.log("ACCOUNT", email, "URL", page.url());

  const pages = [
    ["overview", "/neobrain/dashboard"],
    ["agents", "/neobrain/agents"],
    ["seo", "/neobrain/seo"],
    ["projects", "/neobrain/projects"],
    ["profile", "/neobrain/profile"],
    ["balance", "/neobrain/balance"],
    ["integrations", "/neobrain/integrations"],
  ];
  for (const [name, url] of pages) {
    const localErrs = [];
    const onErr = (e) => localErrs.push("pageerror: " + e.message);
    const onConsole = (m) => { if (m.type() === "error") localErrs.push("console: " + m.text().slice(0, 100)); };
    page.on("pageerror", onErr);
    page.on("console", onConsole);
    let status = 0;
    try {
      const r = await page.goto(BASE + url, { waitUntil: "domcontentloaded", timeout: 20000 });
      status = r ? r.status() : 0;
      await page.waitForLoadState("load", { timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(500);
    } catch (e) { localErrs.push("goto: " + e.message.slice(0, 100)); }
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      return {
        overflow: Math.max(0, de.scrollWidth - de.clientWidth), sw: de.scrollWidth, cw: de.clientWidth,
        title: document.title, h1: (document.querySelector("h1") || {}).textContent || "",
        sidebar: !!document.querySelector("#appSidebar"), topbar: !!document.querySelector(".app-topbar"),
        theme: document.documentElement.getAttribute("data-theme") || "",
      };
    }).catch(() => ({}));
    console.log(`${name}\t${status}\toverflow=${m.overflow}\t${m.sw}/${m.cw}\t${m.title}\t${(m.h1 || "").trim().slice(0, 35)}\tside=${m.sidebar}\ttop=${m.topbar}\terrs=${localErrs.slice(0, 2).join(" | ")}`);
    await page.screenshot({ path: path.join(shots, `figma-${name}.png`), fullPage: true }).catch(() => {});
    page.off("pageerror", onErr);
    page.off("console", onConsole);
  }

  const mobile = await ctx.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  for (const [name, url] of [["overview-mobile", "/neobrain/dashboard"], ["agents-mobile", "/neobrain/agents"], ["seo-mobile", "/neobrain/seo"]]) {
    await mobile.goto(BASE + url, { waitUntil: "domcontentloaded" });
    await mobile.waitForTimeout(800);
    const m = await mobile.evaluate(() => {
      const de = document.documentElement;
      return { overflow: Math.max(0, de.scrollWidth - de.clientWidth), sw: de.scrollWidth, cw: de.clientWidth, title: document.title };
    }).catch(() => ({}));
    console.log(`${name}\toverflow=${m.overflow}\t${m.sw}/${m.cw}\t${m.title}`);
    await mobile.screenshot({ path: path.join(shots, `figma-${name}.png`), fullPage: true }).catch(() => {});
  }
  console.log("ERRORS", JSON.stringify(errs.slice(0, 8)));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
