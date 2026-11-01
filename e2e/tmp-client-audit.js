const { chromium } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const BASE = "https://neobrain.site";
const email = `ui-audit-${Date.now()}@example.com`;
const password = "TestPass123!";

(async () => {
  const shots = path.join("..", "docs", "audit-shots");
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errs = [];
  const bad = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 160)); });
  page.on("response", (r) => { if (r.status() >= 400) bad.push(r.status() + " " + r.url()); });

  async function shot(name) {
    await page.screenshot({ path: path.join(shots, `client-${name}.png`), fullPage: true }).catch(() => {});
  }
  async function metrics(label) {
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      const small = [];
      document.querySelectorAll("a,button,input,select,textarea").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (r.width < 40 || r.height < 40)) {
          small.push((el.id ? "#" + el.id : el.tagName.toLowerCase()) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
      });
      return {
        overflow: Math.max(0, de.scrollWidth - de.clientWidth),
        sw: de.scrollWidth, cw: de.clientWidth,
        small: small.slice(0, 8), smallCount: small.length,
        title: document.title,
        h1: (document.querySelector("h1") || {}).textContent || "",
      };
    }).catch(() => ({}));
    console.log(`${label}\tHTTP? overflow=${m.overflow}\t${m.sw}/${m.cw}\tsmall=${m.smallCount}\t${m.title}\t${(m.h1 || "").trim().slice(0, 45)}\t${m.small.join(", ")}`);
  }

  await page.goto(BASE + "/neobrain/login", { waitUntil: "domcontentloaded" });
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator('#registerForm input[name="displayName"]').fill("UI Audit");
  await page.locator('#registerForm input[name="email"]').fill(email);
  await page.locator('#registerForm input[name="password"]').fill(password);
  await page.locator('#registerForm input[name="consent"]').check();
  await page.locator('#registerForm button[type="submit"]').click();
  await page.waitForURL(/\/neobrain\/chat/, { timeout: 20000 });
  await page.waitForTimeout(1500);
  console.log("REGISTERED", email, "URL", page.url());
  await metrics("chat-register");
  await shot("chat-register");

  // Модалка нового проекта должна открыться автоматически (?new=1).
  const newModalVisible = await page.locator("#newProjectModal").isVisible().catch(() => false);
  console.log("NEW_MODAL_VISIBLE", newModalVisible);
  if (newModalVisible) {
    await page.locator("#newProjectName").fill("UI Audit Project");
    await page.locator("#createNewProjectBtn").click();
    await page.waitForURL(/project=/, { timeout: 20000 });
    await page.waitForTimeout(2500);
  }
  console.log("PROJECT_URL", page.url());
  await metrics("chat-project");
  await shot("chat-project");

  await page.goto(BASE + "/neobrain/projects", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  await metrics("projects");
  await shot("projects");

  await page.goto(BASE + "/neobrain/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await metrics("dashboard");
  await shot("dashboard");

  await page.goto(BASE + "/neobrain/plans", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  await metrics("plans");
  await shot("plans");

  await page.goto(BASE + "/neobrain/cabinet", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1200);
  await metrics("cabinet");
  await shot("cabinet");

  // Мобильный проход по тем же страницам.
  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  const mobileErrs = [];
  mobile.on("pageerror", (e) => mobileErrs.push("pageerror: " + e.message));
  mobile.on("console", (m) => { if (m.type() === "error") mobileErrs.push("console: " + m.text().slice(0, 160)); });
  for (const [label, url] of [
    ["chat-mobile", page.url().includes("project=") ? page.url() : BASE + "/neobrain/chat"],
    ["projects-mobile", BASE + "/neobrain/projects"],
    ["dashboard-mobile", BASE + "/neobrain/dashboard"],
  ]) {
    await mobile.goto(url, { waitUntil: "domcontentloaded" });
    await mobile.waitForTimeout(1400);
    const m = await mobile.evaluate(() => {
      const de = document.documentElement;
      const small = [];
      document.querySelectorAll("a,button,input,select,textarea").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (r.width < 40 || r.height < 40)) {
          small.push((el.id ? "#" + el.id : el.tagName.toLowerCase()) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
      });
      return {
        overflow: Math.max(0, de.scrollWidth - de.clientWidth), sw: de.scrollWidth, cw: de.clientWidth,
        small: small.slice(0, 8), smallCount: small.length, title: document.title,
      };
    }).catch(() => ({}));
    console.log(`${label}\toverflow=${m.overflow}\t${m.sw}/${m.cw}\tsmall=${m.smallCount}\t${m.title}\t${m.small.join(", ")}`);
    await mobile.screenshot({ path: path.join(shots, `client-${label}.png`), fullPage: true }).catch(() => {});
  }

  console.log("ERRORS", JSON.stringify(errs.slice(0, 10)));
  console.log("MOBILE_ERRORS", JSON.stringify(mobileErrs.slice(0, 10)));
  console.log("BAD_RESPONSES", JSON.stringify(Array.from(new Set(bad)).slice(0, 15)));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
