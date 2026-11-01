const { chromium } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const BASE = "https://neobrain.site";
const email = `mobile-check-${Date.now()}@example.com`;
const password = "TestPass123!";

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });

  await page.goto(BASE + "/neobrain/login", { waitUntil: "domcontentloaded" });
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator('#registerForm input[name="displayName"]').fill("Mobile Check");
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(password);
  await page.locator('#registerForm input[name="consent"]').check();
  const pending = new Map();
  page.on("request", (r) => pending.set(r.url(), r.resourceType()));
  page.on("requestfinished", (r) => pending.delete(r.url()));
  page.on("requestfailed", (r) => pending.delete(r.url()));
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForTimeout(4000);
  console.log("URL", page.url(), "READY", await page.evaluate(() => document.readyState).catch(() => "?"));
  console.log("PENDING", JSON.stringify(Array.from(pending.entries()).slice(0, 12)));
  await page.locator("[data-close-new-project]").click().catch(() => {});
  await page.waitForTimeout(600);

  const m = await page.evaluate(() => {
    const de = document.documentElement;
    const g = document.querySelector(".template-gallery");
    const cs = g ? getComputedStyle(g) : null;
    const cards = g ? Array.from(g.querySelectorAll(".template-card")).map((el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    }) : [];
    return {
      overflow: Math.max(0, de.scrollWidth - de.clientWidth), sw: de.scrollWidth, cw: de.clientWidth,
      display: cs ? cs.display : "no-gallery", cols: cs ? cs.gridTemplateColumns : "",
      cards, icons: Array.from(document.querySelectorAll(".ide-global-actions .agent-icon-btn")).map((el) => Math.round(el.getBoundingClientRect().width)),
    };
  });
  console.log("MOBILE_CHAT", JSON.stringify(m));
  console.log("EMAIL", email);
  console.log("ERRORS", JSON.stringify(errs.slice(0, 5)));
  await page.screenshot({ path: path.join("..", "docs", "audit-shots", "mobile-templates-check.png"), fullPage: true }).catch(() => {});
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
