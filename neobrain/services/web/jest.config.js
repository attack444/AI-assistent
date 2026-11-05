// Конфиг Jest для web-сервиса.
module.exports = {
  testEnvironment: "node",
  testTimeout: 20000,
  // Тесты трогают реальные Postgres/Redis (тестовая БД) — не параллелим,
  // чтобы не мешать друг другу общими таблицами.
  maxWorkers: 1,

  // Гейт качества: считаем покрытие контроллеров, а не вендорных статиков.
  // Baseline: 70,16% строк / 57,86% функций (406 тестов).
  // Держим порог чуть ниже, чтобы он ловил регресс, но не был хрупким.
  collectCoverageFrom: ["src/controllers/**/*.js"],
  coverageReporters: ["text-summary"],
  coverageThreshold: {
    global: {
      statements: 45,
      branches: 30,
      functions: 50,
      lines: 70,
    },
  },
};
