import { test, expect } from "@playwright/test";

// Промо-регрессия: мета/OG/микроразметка/аналитика на ключевых страницах.
// Это то, что видят поисковики, VK/Telegram-превью и рекламные системы, —
// ломается незаметно для глаза, поэтому проверяем автоматически.
const PUBLIC_PAGES = [
  "/", "/neobrain/agent", "/neobrain/plans", "/neobrain/examples", "/neobrain/faq",
  "/neobrain/about", "/neobrain/blog", "/neobrain/seo-tools", "/neobrain/learn",
  "/neobrain/oferta", "/neobrain/privacy", "/neobrain/refund", "/neobrain/requisites",
];

test.describe("promo: мета и Open Graph", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path}: title/description/OG/JSON-LD на месте`, async ({ page }) => {
      const res = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 45_000 });
      expect(res?.status(), `${path} должен отвечать 200`).toBeLessThan(400);

      const title = await page.title();
      expect(title.length, `${path}: title ${title.length} симв (нужно 30–65)`).toBeGreaterThanOrEqual(30);
      expect(title.length, `${path}: title длиннее 65`).toBeLessThanOrEqual(65);

      const desc = await page.locator('meta[name="description"]').getAttribute("content");
      expect(desc?.length || 0, `${path}: нет description`).toBeGreaterThan(40);
      expect((desc?.length || 0) <= 165, `${path}: description длиннее 165`).toBe(true);

      const ogImage = await page.locator('meta[property="og:image"]').getAttribute("content");
      expect(ogImage, `${path}: нет og:image`).toBeTruthy();
      expect(ogImage!.startsWith("http"), `${path}: og:image не абсолютный`).toBe(true);

      await expect(page.locator('meta[property="og:type"]')).toHaveCount(1);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveCount(1);
      await expect(page.locator('link[rel="icon"]').first()).toHaveCount(1);
      await expect(page.locator('script[type="application/ld+json"]').first()).toHaveCount(1);

      const h1 = await page.locator("h1").count();
      expect(h1, `${path}: h1=${h1}, нужен ровно один`).toBe(1);
    });
  }

  test("страница входа: OG, twitter, favicon и аналитика на месте", async ({ page }) => {
    await page.goto("/neobrain/login", { waitUntil: "domcontentloaded", timeout: 45_000 });
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveCount(1);
    await expect(page.locator('link[rel="icon"]').first()).toHaveCount(1);
    // Сниппеты Метрики/GA должны присутствовать (активация — после согласия).
    const html = await page.content();
    expect(html).toContain("mc.yandex.ru/metrika/tag.js");
    expect(html).toContain("googletagmanager.com/gtag");
    // Баннер согласия на месте — без него аналитика не активируется (152-ФЗ).
    await expect(page.locator("#ccBanner")).toBeAttached();
  });

  test("служебные: robots.txt, sitemap.xml, manifest", async ({ request }) => {
    for (const url of ["/robots.txt", "/sitemap.xml", "/manifest.json"]) {
      const r = await request.get(url, { maxRedirects: 5, timeout: 20_000 });
      expect(r.status(), `${url} должен отвечать 200`).toBe(200);
    }
    const sitemap = await (await request.get("/sitemap.xml", { timeout: 20_000 })).text();
    expect(sitemap).toContain("<urlset");
    expect(sitemap).toContain("https://neobrain.site/");
    expect(sitemap).not.toContain("uslugi"); // удалённые страницы не должны быть в карте
  });
});
