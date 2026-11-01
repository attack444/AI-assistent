import { test, expect } from "@playwright/test";

// Проверка режима техработ. Запускать только когда флаг включён:
//   MAINTENANCE_EXPECT=1 npx playwright test tests/maintenance.spec.ts
test("сайт закрыт для клиентов, health и вход сотрудников работают", async ({ page }) => {
  test.skip(!process.env.MAINTENANCE_EXPECT, "нужен MAINTENANCE_EXPECT=1 (флаг .maintenance включён)");

  const res = await page.goto("/");
  expect(res?.status()).toBe(503);
  await expect(page.getByText("Идут технические работы")).toBeVisible();
  await page.screenshot({ path: "../docs/audit-shots/maintenance.png", fullPage: false });

  const health = await page.request.get("/health");
  expect(health.status()).toBe(200);

  const agent = await page.request.post("/api/agent/run", { data: {} });
  expect(agent.status()).toBe(503);
  const body = await agent.json();
  expect(body.code).toBe("maintenance");

  const login = await page.request.get("/neobrain/login");
  expect(login.status()).toBe(200);

  const preview = await page.request.get("/p/95962633-d4b8-4a7c-a813-031820930f2b/");
  expect(preview.status()).toBe(503);

  const games = await page.request.get("https://5mb2.ru/");
  expect(games.status()).toBe(200);
});
