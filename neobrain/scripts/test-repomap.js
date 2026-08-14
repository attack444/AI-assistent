// =============================================================================
//  Юнит-тесты repomap (паттерн Aider): извлечение символов, PageRank-ранжирование
//  и упаковка под токен-бюджет. Без сети и без модели.
//  ЗАПУСК:  node scripts/test-repomap.js
// =============================================================================
const assert = require("assert");
const path = require("path");
const { buildRepoMap } = require(path.join(
  __dirname,
  "../services/worker/src/agent-core/repomap"
));

// Синтетический мультифайловый проект:
//   index.html → грузит game.js и вызывает startGame()
//   game.js    → определяет startGame(), внутри зовёт drawBoard()/tick()
//   utils.js   → определяет drawBoard()/tick()/helper() (самый «используемый»)
const files = [
  {
    path: "index.html",
    content: `<!doctype html><html><body>
      <canvas id="board"></canvas>
      <script src="game.js"></script>
      <script src="utils.js"></script>
      <script>startGame();</script>
    </body></html>`,
  },
  {
    path: "game.js",
    content: `function startGame(){ drawBoard(); setInterval(tick, 100); }
      function pauseGame(){ /* ... */ }`,
  },
  {
    path: "utils.js",
    content: `function drawBoard(){ /* ... */ }
      function tick(){ drawBoard(); }
      function helper(){ return 42; }`,
  },
];

(function run() {
  const rm = buildRepoMap(files, { budgetTokens: 1024, mentioned: ["game"] });

  // 1) Карта не пустая и содержит ключевые символы.
  assert.ok(rm.map.length > 0, "карта пустая");
  assert.ok(/startGame/.test(rm.map), "нет startGame в карте");
  assert.ok(/drawBoard/.test(rm.map), "нет drawBoard в карте");
  console.log("✓ карта содержит ключевые символы");

  // 2) Самый используемый файл (utils.js) ранжируется выше index.html.
  const r = rm.fileRank;
  assert.ok(r["utils.js"] > r["index.html"], `utils.js должен быть важнее index.html (${r["utils.js"]} vs ${r["index.html"]})`);
  console.log("✓ PageRank: utils.js важнее index.html", { utils: r["utils.js"].toFixed(4), index: r["index.html"].toFixed(4) });

  // 3) Топ-символ — из файла с высоким рангом (utils.js или game.js), не из index.html.
  assert.notStrictEqual(rm.ranked[0].file, "index.html", "топ-символ не должен быть из index.html");
  console.log("✓ топ-символ:", rm.ranked[0].name, "из", rm.ranked[0].file);

  // 4) Крошечный бюджет обрезает карту (упаковка работает).
  const tiny = buildRepoMap(files, { budgetTokens: 12 });
  assert.ok(tiny.symbolsUsed < tiny.totalSymbols, "маленький бюджет должен обрезать символы");
  console.log(`✓ бюджет: при 12 токенах вошло ${tiny.symbolsUsed}/${tiny.totalSymbols} символов`);

  console.log("\nВсе проверки repomap пройдены ✅");
})();
