import { test, expect } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL || "https://neobrain.site";

function csrfFromSetCookie(setCookie: string | undefined) {
  if (!setCookie) return "";
  const m = setCookie.match(/csrf=([^;]+)/);
  return m?.[1] || "";
}

test("API: авто-проверка hello-print на проде", async ({ request }) => {
  const loginRes = await request.get(`${baseURL}/neobrain/login`, { timeout: 60_000 });
  expect(loginRes.ok()).toBeTruthy();
  const csrf = csrfFromSetCookie(loginRes.headers()["set-cookie"]);

  const res = await request.post(`${baseURL}/api/learn/check`, {
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    data: {
      courseSlug: "python-start",
      lessonSlug: "hello-print",
      files: [{ path: "main.py", content: "print(\"Привет, NeoBrain!\")" }],
    },
    timeout: 60_000,
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  expect(body.passed).toBe(true);
  expect(body.results?.length).toBeGreaterThan(0);
});

// Полный UI-путь
test("гость: редактор + проверка (UI)", async ({ page }) => {
  test.skip(!process.env.E2E_FULL_UI, "задайте E2E_FULL_UI=1 для UI-прогона");

  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.goto("/neobrain/learn/python-start/hello-print", { waitUntil: "load", timeout: 90_000 });
  await page.waitForSelector("#learnWorkspace", { timeout: 45_000 });
  await page.locator("#fileEditor").fill("print(\"Привет, NeoBrain!\")");

  const [checkRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/learn/check") && r.status() === 200, {
      timeout: 30_000,
    }),
    page.locator("#checkBtn").click(),
  ]);
  const body = await checkRes.json();
  expect(body.passed).toBe(true);
});

test("каталог обучения показывает треки и курсы", async ({ request }) => {
  const res = await request.get(`${baseURL}/neobrain/learn`, { timeout: 60_000 });
  expect(res.ok()).toBeTruthy();
  const html = await res.text();
  expect(html).toContain("python-start");
  expect(html).toContain("Git и DevOps");
  expect(html).toContain("project-landing");
  expect(html).toContain("project-mini-game");
  expect(html).toContain("production-stores");
  expect(html).toContain("production-capacitor");
  expect(html).toContain("production-expo");
  expect(html).toContain("production-neobrain-ship");
  expect(html).toContain("Capacitor");
  expect(html).toContain("Реальные проекты");
  expect(html).toContain("Путь в продакшен");
});

test("SEO-инструменты: страница и quick-check API", async ({ request }) => {
  const pageRes = await request.get(`${baseURL}/neobrain/seo-tools`, { timeout: 60_000 });
  expect(pageRes.ok()).toBeTruthy();
  const html = await pageRes.text();
  expect(html).toContain("SEO-инструменты");
  expect(html).toContain("utm_source");

  const csrf = csrfFromSetCookie(pageRes.headers()["set-cookie"]);
  const checkRes = await request.post(`${baseURL}/api/seo/quick-check`, {
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    data: { url: "https://neobrain.site/neobrain" },
    timeout: 60_000,
  });
  expect(checkRes.ok()).toBeTruthy();
  const body = await checkRes.json();
  expect(body.ok).toBe(true);
  expect(body.status).toBeGreaterThan(0);
});
