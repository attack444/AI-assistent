import { defineConfig } from "@playwright/test";

// По умолчанию гоняем против реального прод-домена (E2E_BASE_URL можно
// переопределить на стейджинг, если он появится). Никакого mock-сервера —
// эти тесты проверяют то, что видит настоящий клиент.
export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  fullyParallel: false, // тесты создают реальные аккаунты — не гоняем параллельно
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "https://neobrain.site",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { args: ["--no-sandbox", "--disable-setuid-sandbox"] },
  },
});
