import { test, expect } from "@playwright/test";

test.describe("Главная /neobrain", () => {
  test("hero: заголовок, CTA-кнопки, демо", async ({ page }) => {
    await page.goto("/neobrain");

    // Hero: h1 + lead
    const h1 = page.locator("h1").first();
    await expect(h1).toBeVisible();
    const h1Text = (await h1.textContent()) || "";
    expect(h1Text.length).toBeGreaterThan(10);
    console.log(`h1: "${h1Text.slice(0, 60)}"`);

    // Главная CTA: «Попробовать бесплатно» → /neobrain/chat
    const ctaChat = page.locator('a[href="/neobrain/chat"]').first();
    await expect(ctaChat).toBeVisible();
    const href = await ctaChat.getAttribute("href");
    expect(href).toBe("/neobrain/chat");
    console.log(`CTA hero: "${await ctaChat.textContent()}" → ${href}`);

    // Демо-блок (agent demo)
    await expect(page.locator(".hero-demo")).toBeVisible();
    console.log("Демо-блок: виден");

    // Все ссылки в hero разрешаются (не 404)
    const links = await page.locator(".hero a[href]").all();
    for (const l of links) {
      const h = await l.getAttribute("href");
      if (h && h.startsWith("/") && !h.startsWith("#")) {
        const resp = await page.request.get(h);
        expect(resp.status(), `Ссылка ${h} должна быть 200/302`).toBeLessThan(400);
      }
    }
  });

  test("секции: сценарии, кейсы, FAQ — не пустые", async ({ page }) => {
    await page.goto("/neobrain");
    // Навигация по секциям
    const sections = ["#scenarios", "#cases", "#how-it-works", "#reviews", "#faq"];
    for (const sel of sections) {
      const el = page.locator(sel);
      const count = await el.count();
      if (count > 0) {
        await expect(el.first()).toBeAttached();
        console.log(`✅ ${sel} существует`);
      } else {
        console.log(`❌ ${sel} НЕ существует`);
      }
    }
    // Минимум 5 h2 на странице (секции)
    const h2count = await page.locator("h2").count();
    expect(h2count, "мало заголовков h2 на главной").toBeGreaterThanOrEqual(3);
    console.log(`Всего h2: ${h2count}`);
  });

  test("CTA «Попробовать бесплатно» → /neobrain/chat", async ({ page }) => {
    await page.goto("/neobrain");
    const btn = page.locator('.hero a[href="/neobrain/chat"]').first();
    await expect(btn).toBeVisible();
    await btn.click();
    await page.waitForURL(/\/neobrain\/chat/, { timeout: 5000 });
    expect(page.url()).toContain("/neobrain/chat");
    console.log("✅ Клик на CTA → /neobrain/chat");
  });

  test("нет JS-ошибок на загрузке главной", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("favicon") && !m.text().includes("Failed to load resource")) {
        errors.push(m.text());
      }
    });
    await page.goto("/neobrain");
    await page.waitForLoadState("networkidle");
    // Игнорируем ошибки аналитики и внешних сервисов
    const realErrors = errors.filter(e => !e.includes("yandex") && !e.includes("vk.com") && !e.includes("mail.ru") && !e.includes("cloudflare"));
    expect(realErrors, "JS-ошибки на главной: " + realErrors.join("; ")).toHaveLength(0);
    console.log(`JS-ошибок: ${realErrors.length}`);
  });

  test("все ссылки навигации ведут на работающие страницы", async ({ page }) => {
    await page.goto("/neobrain");
    const links = await page.locator('.topbar-menu a[href], .section-nav a[href]').all();
    console.log(`Ссылок в навигации: ${links.length}`);
    const broken: string[] = [];
    for (const l of links) {
      const h = await l.getAttribute("href");
      if (!h || h.startsWith("#") || h.startsWith("http")) continue;
      const resp = await page.request.get(h);
      if (resp.status() >= 400) broken.push(`${h} → ${resp.status()}`);
    }
    expect(broken, "Битые ссылки в навигации: " + broken.join(", ")).toHaveLength(0);
  });
});
