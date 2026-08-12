import { expect, test, type Page } from "@playwright/test";

const SKELETONS = '[data-slot="skeleton"]';

async function waitForData(page: Page) {
  await expect
    .poll(() => page.locator(SKELETONS).count(), { timeout: 20_000 })
    .toBe(0);
}

/** Nothing may push the document sideways on a 390 px viewport. */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("iPhone 14", () => {
  test("страницы не вылезают за пределы экрана", async ({ page }) => {
    for (const path of ["/", "/admin", "/admin/logs", "/admin/settings"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await waitForData(page);
      await expectNoSidewaysScroll(page);
    }
  });

  test("широкая таблица скроллится внутри своего контейнера", async ({ page }) => {
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await waitForData(page);

    const container = page.locator('[data-slot="table-container"]').first();
    const box = await container.evaluate((node) => ({
      scrollable: node.scrollWidth > node.clientWidth,
      overflowX: getComputedStyle(node).overflowX,
    }));

    expect(box).toEqual({ scrollable: true, overflowX: "auto" });

    // Scrolling the table must not drag the page along with it.
    await container.evaluate((node) => node.scrollTo({ left: 400 }));
    await expectNoSidewaysScroll(page);
  });

  test("сайдбар сворачивается в бургер и закрывается после перехода", async ({
    page,
  }) => {
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await waitForData(page);

    const burger = page.getByRole("button", { name: "Открыть меню" });
    await expect(burger).toBeVisible();
    await burger.click();

    const drawer = page.locator('[data-slot="sheet-content"]');
    await expect(drawer.locator("nav a")).toHaveCount(5);

    await drawer.locator("nav a", { hasText: "Управление 5mb2.ru" }).click();
    await page.waitForURL("**/admin/5mb2");
    await expect(drawer).toHaveCount(0);
    await waitForData(page);
    await expectNoSidewaysScroll(page);
  });

  test("IDE превращается в три вкладки вместо трёх колонок", async ({ page }) => {
    await page.goto("/ide", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('textarea[aria-label="Редактор кода"]');

    await expect(page.locator('[data-slot="resizable-panel"]')).toHaveCount(0);
    await expect(page.locator('textarea[aria-label="Редактор кода"]')).toHaveCount(1);

    for (const name of ["Файлы", "Чат", "Редактор"]) {
      await page.getByRole("tab", { name }).click();
      await expect(page.getByRole("tab", { name })).toHaveAttribute(
        "data-state",
        "active"
      );
    }

    await expectNoSidewaysScroll(page);
  });
});
