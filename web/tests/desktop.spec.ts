import { expect, test, type Page } from "@playwright/test";

const SKELETONS = '[data-slot="skeleton"]';

async function waitForData(page: Page) {
  await expect
    .poll(() => page.locator(SKELETONS).count(), { timeout: 20_000 })
    .toBe(0);
}

function horizontalOverflow(page: Page) {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
}

test.describe("хостинг-админка", () => {
  test("показывает скелетоны до прихода данных", async ({ page }) => {
    await page.goto("/admin", { waitUntil: "domcontentloaded" });

    // The placeholders must be on screen before the first payload lands.
    expect(await page.locator(SKELETONS).count()).toBeGreaterThan(10);

    await waitForData(page);
    await expect(page.getByText("Последние регистрации", { exact: true })).toBeVisible();
    await expect(page.locator('[data-slot="progress"]')).toHaveCount(3);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("светлая тема даёт белый холст", async ({ page }) => {
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForData(page);

    const background = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    // Chromium serialises oklch(1 0 0) as lab(100 0 0).
    expect(background.replace(/\s+/g, "")).toMatch(/^(rgb\(255,255,255\)|lab\(10000\))$/);
  });

  test("публикация: спиннер, блокировка и тост", async ({ page }) => {
    await page.goto("/admin/5mb2", { waitUntil: "domcontentloaded" });
    await waitForData(page);

    // Target the row: the button label changes the instant it is clicked.
    const draft = page
      .locator("tr", { hasText: "Neon Drift — крупный патч 1.4" })
      .locator("button")
      .first();
    await expect(draft).toBeEnabled();

    let requests = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/publish")) {
        requests += 1;
      }
    });

    await draft.click();
    await expect(draft).toBeDisabled();
    await expect(draft.locator("svg.animate-spin")).toBeVisible();
    await expect(draft).toHaveText(/Публикуем/);

    // Clicking again while disabled must not queue a second publish.
    await draft.click({ force: true, timeout: 1_500 }).catch(() => {});

    const toast = page.locator('[data-sonner-toast][data-type="success"]');
    await expect(toast).toContainText("Новость успешно опубликована!");
    await expect(draft).toHaveText(/Опубликовано/);
    expect(requests).toBe(1);
  });

  test("тройной клик по «Сохранить» шлёт один запрос", async ({ page }) => {
    await page.goto("/admin/settings", { waitUntil: "domcontentloaded" });

    let requests = 0;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.url().endsWith("/api/admin/settings")
      ) {
        requests += 1;
      }
    });

    const save = page.locator('button[type="submit"]').first();
    await save.click();
    await save.click({ force: true, timeout: 1_000 }).catch(() => {});
    await save.click({ force: true, timeout: 1_000 }).catch(() => {});

    await expect(save).toBeDisabled();
    await expect(save.locator("svg.animate-spin")).toBeVisible();
    await expect(
      page.locator('[data-sonner-toast][data-type="success"]')
    ).toContainText("Настройки сохранены");
    expect(requests).toBe(1);
  });
});

test.describe("ИИ-среда разработки", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/ide", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('textarea[aria-label="Редактор кода"]');
  });

  test("три колонки 20 / 50 / 30, смонтированные один раз", async ({ page }) => {
    const widths = await page.evaluate(() => {
      const panels = [...document.querySelectorAll('[data-slot="resizable-panel"]')];
      const total = panels.reduce((sum, p) => sum + p.getBoundingClientRect().width, 0);
      return panels.map((p) => Math.round((p.getBoundingClientRect().width / total) * 100));
    });
    expect(widths).toEqual([20, 50, 30]);

    // The tabbed phone layout must not coexist with the desktop one, or the
    // explorer, editor and chat would each exist twice.
    await expect(page.locator('textarea[aria-label="Редактор кода"]')).toHaveCount(1);
    await expect(page.locator('textarea[aria-label="Сообщение агенту"]')).toHaveCount(1);
  });

  test("код подсвечен и наложение совпадает с textarea", async ({ page }) => {
    expect(await page.locator("pre.code-surface .token").count()).toBeGreaterThan(20);

    // A drift between the painted text and the textarea would misplace the caret.
    const metrics = await page.evaluate(() => {
      const pre = document.querySelector("pre.code-surface");
      const textarea = document.querySelector('textarea[aria-label="Редактор кода"]');
      if (!pre || !textarea) return null;

      const a = pre.getBoundingClientRect();
      const b = textarea.getBoundingClientRect();
      const sa = getComputedStyle(pre);
      const sb = getComputedStyle(textarea);
      return {
        dx: Math.abs(a.left - b.left),
        dy: Math.abs(a.top - b.top),
        font: sa.fontFamily === sb.fontFamily && sa.fontSize === sb.fontSize,
        line: sa.lineHeight === sb.lineHeight,
        padding: sa.padding === sb.padding,
      };
    });

    expect(metrics).toMatchObject({ font: true, line: true, padding: true });
    expect(metrics!.dx).toBeLessThan(1);
    expect(metrics!.dy).toBeLessThan(1);
  });

  test("вкладки открываются и закрываются крестиком", async ({ page }) => {
    await expect(page.locator('[role="tab"]')).toHaveCount(2);
    await page.getByRole("button", { name: "seo.ts" }).click();
    await expect(page.locator('[role="tab"]')).toHaveCount(3);
    await page.getByRole("button", { name: "Закрыть seo.ts" }).click();
    await expect(page.locator('[role="tab"]')).toHaveCount(2);
  });

  test("чат: индикатор набора и автопрокрутка вниз", async ({ page }) => {
    const composer = page.getByRole("textbox", { name: "Сообщение агенту" });
    await composer.fill("Проверь SEO и мета-теги");
    await composer.press("Enter");

    await expect(page.getByRole("button", { name: "Отправить" })).toHaveAttribute(
      "aria-busy",
      "true"
    );
    await expect(page.locator("span.animate-bounce")).toHaveCount(3);
    await expect(page.locator("span.animate-bounce")).toHaveCount(0, {
      timeout: 20_000,
    });

    const distanceFromBottom = await page.evaluate(() => {
      const log = document.querySelector('[aria-label="История переписки с ИИ"]')!;
      return log.scrollHeight - log.scrollTop - log.clientHeight;
    });
    expect(distanceFromBottom).toBeLessThan(4);
  });

  test("деплой ведёт индикатор Docker из красного в зелёный", async ({ page }) => {
    const status = page.getByRole("status");
    await expect(status).toHaveAttribute("aria-label", "Docker: остановлен");

    await page.getByRole("button", { name: /Развернуть|Разворачиваем/ }).click();
    await expect(status).toHaveAttribute("aria-label", "Docker: запускается");
    await expect(status).toHaveAttribute("aria-label", "Docker: запущен", {
      timeout: 20_000,
    });
    await expect(
      page.locator('[data-sonner-toast][data-type="success"]')
    ).toContainText("preview-sunduk.neobrain.site");
  });
});
