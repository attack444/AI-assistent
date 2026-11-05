// Конфиг Jest для web-сервиса.
module.exports = {
  testEnvironment: "node",
  testTimeout: 20000,
  // Тесты трогают реальные Postgres/Redis (тестовая БД) — не параллелим,
  // чтобы не мешать друг другу общими таблицами.
  maxWorkers: 1,

  // Гейт качества: считаем покрытие контроллеров, а не вендорных статиков.
  // Baseline после VK/SEO/analytics/wallet/CMS/github-тестов: ~51% строк.
  // Держим порог чуть ниже, чтобы он ловил регресс, но не был хрупким.
  collectCoverageFrom: ["src/controllers/**/*.js"],
  coverageReporters: ["text-summary"],
  coverageThreshold: {
    global: {
      statements: 45,
      branches: 30,
      functions: 40,
      lines: 58,
    },
  },
};
