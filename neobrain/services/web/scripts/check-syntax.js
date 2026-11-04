// Быстрый синтаксический гейт: парсит серверные JS-файлы web без запуска
// тестов. Браузерные бандлы в src/public не трогаем: там есть ES-модули,
// которые vm.Script не разбирает без ESM-флага.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["src", "tests"];
const SKIP = new Set(["node_modules", ".git", "coverage", "test-results", "public"]);
let checked = 0;
const errors = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith(".js")) {
      checked++;
      try {
        new vm.Script(fs.readFileSync(full, "utf8"), { filename: full });
      } catch (err) {
        errors.push(`${path.relative(ROOT, full)}: ${err.message}`);
      }
    }
  }
}

for (const dir of DIRS) {
  const full = path.join(ROOT, dir);
  if (fs.existsSync(full)) walk(full);
}

if (errors.length) {
  console.error(`[syntax] ошибок: ${errors.length}`);
  for (const e of errors) console.error("  " + e);
  process.exit(1);
}
console.log(`[syntax] OK: ${checked} файлов`);
