// Конфиг Jest для web-сервиса.
module.exports = {
  testEnvironment: "node",
  testTimeout: 20000,
  // Тесты трогают реальные Postgres/Redis (тестовая БД) — не параллелим,
  // чтобы не мешать друг другу общими таблицами.
  maxWorkers: 1,

  // Гейт качества: считаем покрытие контроллеров, а не вендорных статиков.
  // Порог ниже текущего baseline (39% строк), чтобы гейт не был хрупким;
  // повышаем его по мере добавления тестов.
  collectCoverageFrom: ["src/controllers/**/*.js"],
  coverageReporters: ["text-summary"],
  coverageThreshold: {
    global: {
      statements: 33,
      branches: 20,
      functions: 22,
      lines: 35,
    },
  },
};
