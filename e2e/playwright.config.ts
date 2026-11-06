import { defineConfig } from "@playwright/test";

// По умолчанию гоняем против реального прод-домена (E2E_BASE_URL можно
// переопределить на стейджинг, если он появится). Никакого mock-сервера —
// эти тесты проверяют то, что видит настоящий клиент.
export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  fullyParallel: false, // тесты создают реальные аккаунты — не гоняем параллельно
  workers: 1, // одновременно только 1 тест: логин под одним аккаунтом инвалидирует сессию
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "https://neobrain.site",
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS === "1",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        ...(process.env.E2E_ORIGIN_IP
          ? [`--host-resolver-rules=MAP neobrain.site ${process.env.E2E_ORIGIN_IP}`]
          : []),
      ],
    },
  },
});
