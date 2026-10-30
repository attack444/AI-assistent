import { test, expect } from "@playwright/test";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./_creds";

const EMAIL = ADMIN_EMAIL;
const PASSWORD = ADMIN_PASSWORD;

test.describe("Чат: кнопки и preview", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/neobrain/login");
    await page.locator('#loginForm input[name="email"]').fill(EMAIL);
    await page.locator('#loginForm input[name="password"]').fill(PASSWORD);
    await page.locator('#loginForm button[type="submit"]').click();
    await page.waitForURL(/\/neobrain\/cabinet/, { timeout: 15000 });
  });

  test("topbar: 📁, 🚀, ⚙", async ({ page }) => {
    await page.goto("/neobrain/chat");
    const projectsBtn = page.locator('a[href="/neobrain/projects"]').first();
    const deployBtn = page.locator('#deployPanelBtn');
    const settingsBtn = page.locator('#settingsBtn');
    await expect(projectsBtn).toBeVisible();
    await expect(deployBtn).toBeVisible();
    await expect(settingsBtn).toBeVisible();

    await projectsBtn.click();
    await page.waitForURL(/\/neobrain\/projects/, { timeout: 5000 });

    await page.goto("/neobrain/chat");
    await page.locator('#deployPanelBtn').click();
    await expect(page.locator('#deployModal')).toBeVisible();
    await page.locator('#deployModal .ide-modal-close').first().click();
    await expect(page.locator('#deployModal')).toBeHidden();

    await page.locator('#settingsBtn').click();
    await expect(page.locator('#settingsModal')).toBeVisible();
  });

  test("preview: ⟳ и ↗ видны, клик не падает", async ({ page }) => {
    await page.goto("/neobrain/chat");
    const refreshBtn = page.locator('#ideRefreshPreviewBtn');
    const openBtn = page.locator('#ideOpenInNewTabBtn');
    await expect(refreshBtn).toBeVisible();
    await expect(openBtn).toBeVisible();
    await refreshBtn.click();
    await page.waitForTimeout(500);
    await expect(page.locator('.ide-layout')).toBeVisible();
  });

  test("CodeMirror загружен (CSP не блокирует cdnjs)", async ({ page }) => {
    const cspErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" && m.text().toLowerCase().includes("content security policy")) {
        cspErrors.push(m.text());
      }
    });
    await page.goto("/neobrain/chat");
    await page.waitForLoadState("networkidle");
    const hasCodeMirror = await page.evaluate(() => typeof (window as any).CodeMirror !== "undefined");
    expect(hasCodeMirror, "CodeMirror не загрузился").toBe(true);
    expect(cspErrors.filter(e => e.includes("cdnjs"))).toHaveLength(0);
  });
});
