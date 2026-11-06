import { test, expect } from "@playwright/test";

// Регрессия на убранные страницы (P3, 2026-11-06): ручной SEO-контур и
// лендинг деплоя закрыты. Проверяем, что старые адреса ведут на живые
// страницы через 301/302, а не в 404.
test.describe("редиректы убранных страниц", () => {
  test("/neobrain/uslugi → 301 на seo-tools", async ({ request }) => {
    const res = await request.get("/neobrain/uslugi", { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers()["location"]).toBe("/neobrain/seo-tools");
  });

  test("/neobrain/uslugi/:slug → 301 на seo-tools", async ({ request }) => {
    const res = await request.get("/neobrain/uslugi/audit", { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers()["location"]).toBe("/neobrain/seo-tools");
  });

  test("/neobrain/deploy → 302 на /neobrain/chat", async ({ request }) => {
    const res = await request.get("/neobrain/deploy", { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers()["location"]).toBe("/neobrain/chat");
  });

  test("по ссылке /neobrain/uslugi открывается рабочий SEO-инструмент", async ({ page }) => {
    const res = await page.goto("/neobrain/uslugi", { waitUntil: "domcontentloaded", timeout: 45_000 });
    expect(res?.status()).toBeLessThan(400);
    expect(new URL(page.url()).pathname).toBe("/neobrain/seo-tools");
    await expect(page.locator("h1").first()).toBeVisible();
  });

  test("цепочка /neobrain/deploy → chat → ide не заканчивается 404 (гость → вход)", async ({ page }) => {
    const res = await page.goto("/neobrain/deploy", { waitUntil: "domcontentloaded", timeout: 45_000 });
    expect(res?.status()).toBeLessThan(400);
    // deploy → chat → ide → (requireAuth) вход. Гость должен оказаться на
    // странице входа, а не на 404.
    expect(new URL(page.url()).pathname).toMatch(/^\/(neobrain\/login|login)\/?$/);
  });
});
