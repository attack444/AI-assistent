import { test } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";
import * as fs from "fs";
import * as path from "path";

type PageDef = { path: string; name: string; needAuth?: boolean };

const PUBLIC_PAGES: PageDef[] = [
  { path: "/neobrain", name: "Главная" },
  { path: "/neobrain/about", name: "О нас" },
  { path: "/neobrain/agent", name: "Агент (лендинг)" },
  { path: "/neobrain/blog", name: "Блог" },
  { path: "/neobrain/chat", name: "Чат (агент)" },
  { path: "/neobrain/deploy", name: "Деплой (лендинг)" },
  { path: "/neobrain/examples", name: "Примеры" },
  { path: "/neobrain/faq", name: "FAQ" },
  { path: "/neobrain/forgot-password", name: "Забыли пароль" },
  { path: "/neobrain/guides/first-apk", name: "Гайд APK" },
  { path: "/neobrain/learn", name: "Обучение" },
  { path: "/neobrain/login", name: "Логин" },
  { path: "/neobrain/plans", name: "Тарифы" },
  { path: "/neobrain/reset-password", name: "Сброс пароля" },
  { path: "/neobrain/seo-tools", name: "SEO-инструменты" },
  { path: "/neobrain/uslugi", name: "Услуги" },
  { path: "/neobrain/vk-app", name: "VK Mini App" },
  { path: "/neobrain/privacy", name: "Политика" },
  { path: "/neobrain/oferta", name: "Оферта" },
  { path: "/neobrain/refund", name: "Возврат" },
  { path: "/neobrain/requisites", name: "Реквизиты" },
  { path: "/games", name: "5mb2: главная" },
  { path: "/games/catalog", name: "5mb2: каталог" },
  { path: "/games/releases", name: "5mb2: релизы" },
  { path: "/games/blog", name: "5mb2: блог" },
  { path: "/games/about", name: "5mb2: о проекте" },
  { path: "/games/oferta", name: "5mb2: оферта" },
  { path: "/games/terms", name: "5mb2: соглашение" },
  { path: "/games/privacy", name: "5mb2: конфиденциальность" },
  { path: "/games/credits", name: "5mb2: кредиты" },
  { path: "/games/requisites", name: "5mb2: реквизиты" },
];

const AUTH_PAGES: PageDef[] = [
  { path: "/neobrain/cabinet", name: "Кабинет", needAuth: true },
  { path: "/neobrain/projects", name: "Проекты", needAuth: true },
  { path: "/neobrain/reports", name: "Отчёты", needAuth: true },
  { path: "/neobrain/seo", name: "SEO-отчёты", needAuth: true },
  { path: "/neobrain/integrations", name: "Интеграции", needAuth: true },
  { path: "/neobrain/admin", name: "Админка", needAuth: true },
];

const SHOT_DIR = path.join(__dirname, "..", "test-results", "pages");
if (!fs.existsSync(SHOT_DIR)) fs.mkdirSync(SHOT_DIR, { recursive: true });

// Не считаем ошибкой известные шумы (favicon, внешние скрипты, реклама)
const IGNORE_ERRORS = [
  "favicon",
  "Failed to load resource",
  "net::ERR_BLOCKED_BY_CLIENT",
  "cloudflareinsights",
  "mc.yandex",
  "vk.com/rtrg",
  "top-fwz1.mail.ru",
];

function isRealError(msg: string): boolean {
  return !IGNORE_ERRORS.some((pat) => msg.toLowerCase().includes(pat.toLowerCase()));
}

test.describe("Pages audit", () => {
  test("авторизованные страницы", async ({ page }) => {
    // Логин
    await page.goto("/neobrain/login");
    await page.locator('#loginForm input[name="email"]').fill(ADMIN_EMAIL);
    await page.locator('#loginForm input[name="password"]').fill(ADMIN_PASSWORD);
    await page.locator('#loginForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15000 });

    const results: any[] = [];
    for (const p of AUTH_PAGES) {
      const errors: string[] = [];
      page.on("pageerror", (e) => { if (isRealError(e.message)) errors.push("JS: " + e.message.slice(0, 200)); });
      page.on("console", (m) => { if (m.type() === "error" && isRealError(m.text())) errors.push("CONSOLE: " + m.text().slice(0, 200)); });

      let status = 0, h1 = "", emptyHrefs = 0;
      try {
        const resp = await page.goto(p.path, { waitUntil: "domcontentloaded", timeout: 20000 });
        status = resp?.status() || 0;
        h1 = ((await page.locator("h1").first().textContent({ timeout: 2000 }).catch(() => "")) || "").trim().slice(0, 80);
        emptyHrefs = await page.locator('a[href=""], a:not([href])').count();
      } catch (e: any) {
        errors.push("NAV: " + (e.message || "").slice(0, 150));
      }

      await page.screenshot({ path: path.join(SHOT_DIR, "auth" + p.path.replace(/\//g, "_") + ".png"), fullPage: false }).catch(() => {});
      page.removeAllListeners("pageerror");
      page.removeAllListeners("console");

      const isBad = status >= 400 || !h1 || errors.length > 0;
      results.push({ path: p.path, name: p.name, status, h1, errors: errors.slice(0, 3), emptyHrefs, bad: isBad });
    }
    fs.writeFileSync(path.join(SHOT_DIR, "auth.json"), JSON.stringify(results, null, 2));
    console.log("\n=== АВТОРИЗОВАННЫЕ СТРАНИЦЫ ===");
    for (const r of results) {
      const icon = r.bad ? "❌" : "✅";
      console.log(`${icon} ${r.name.padEnd(25)} ${r.status} h1="${r.h1.slice(0,40)}" errs=${r.errors.length} emptyHrefs=${r.emptyHrefs}`);
      if (r.errors.length) r.errors.forEach((e: string) => console.log(`     → ${e}`));
    }
  });

  test("публичные страницы", async ({ page, context }) => {
    const results: any[] = [];
    for (const p of PUBLIC_PAGES) {
      const errors: string[] = [];
      page.on("pageerror", (e) => { if (isRealError(e.message)) errors.push("JS: " + e.message.slice(0, 200)); });
      page.on("console", (m) => { if (m.type() === "error" && isRealError(m.text())) errors.push("CONSOLE: " + m.text().slice(0, 200)); });

      let status = 0, h1 = "", emptyHrefs = 0, hashLinks = 0;
      try {
        const resp = await page.goto(p.path, { waitUntil: "domcontentloaded", timeout: 20000 });
        status = resp?.status() || 0;
        h1 = (await page.locator("h1").first().textContent({ timeout: 2000 }).catch(() => "")) || "";
        h1 = h1.trim().slice(0, 80);
        emptyHrefs = await page.locator('a[href=""], a:not([href])').count();
        hashLinks = await page.locator('a[href="#"]').count();
      } catch (e: any) {
        errors.push("NAV: " + (e.message || "").slice(0, 150));
      }

      await page.screenshot({ path: path.join(SHOT_DIR, p.path.replace(/\//g, "_") + ".png"), fullPage: false }).catch(() => {});
      page.removeAllListeners("pageerror");
      page.removeAllListeners("console");

      const isBad = status >= 400 || !h1 || errors.length > 0;
      results.push({ path: p.path, name: p.name, status, h1, errors: errors.slice(0, 3), emptyHrefs, hashLinks, bad: isBad });
    }
    fs.writeFileSync(path.join(SHOT_DIR, "public.json"), JSON.stringify(results, null, 2));
    console.log("\n=== ПУБЛИЧНЫЕ СТРАНИЦЫ ===");
    for (const r of results) {
      const icon = r.bad ? "❌" : "✅";
      console.log(`${icon} ${r.name.padEnd(25)} ${r.status} h1="${r.h1.slice(0,40)}" errs=${r.errors.length} emptyHrefs=${r.emptyHrefs} hash=${r.hashLinks}`);
      if (r.errors.length) r.errors.forEach((e: string) => console.log(`     → ${e}`));
    }
  });
});
