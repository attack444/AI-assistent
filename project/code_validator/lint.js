#!/usr/bin/env node
// =============================================================================
//  lint.js — Node-хелпер для code_validator.py.
//  Читает исходный код из stdin, путь/имя файла — из argv[2] (нужно ESLint'у
//  для выбора парсера/расширения), печатает в stdout JSON:
//    {"valid": bool, "fatal": bool, "errors": ["строка: сообщение", ...]}
//
//  Проверяем ТОЛЬКО критические синтаксические ошибки (fatal parse error) —
//  без единого стилевого правила (rules: {}), поэтому "невалидно" здесь
//  значит буквально "код не парсится", а не "не тот стиль кавычек".
//  JSX включён через languageOptions (espree, встроенный парсер ESLint,
//  поддерживает JSX без доп. зависимостей — polyfill для React из коробки).
// =============================================================================
const { ESLint } = require("eslint");
const path = require("path");

async function main() {
  const filePath = path.resolve(process.argv[2] || "input.js");
  let code = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) code += chunk;

  const eslint = new ESLint({
    // Без этого ESLint молча помечает файл "ignored: outside of base path",
    // если filePath лежит вне process.cwd() (а вызывающий процесс — Python
    // code_validator.py — обычно запускается из совсем другого каталога).
    // Ставим cwd = папка самого файла, тогда он всегда "внутри".
    cwd: path.dirname(filePath),
    overrideConfigFile: true, // не искать eslint.config.js проекта на диске
    overrideConfig: {
      // Без "files" (и с голым "**/*" — на практике тоже не срабатывает)
      // ESLint 9 (flat config) молча помечает файл как "ignored: no matching
      // configuration" (severity:1 warning, НЕ error) — выглядело бы как
      // "код валиден", хотя его вообще не проверили. Перечисляем расширения
      // явно — единственный вариант, который реально сработал на практике.
      files: ["**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs", "**/*.ts", "**/*.tsx"],
      languageOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      rules: {},
    },
  });

  let results;
  try {
    results = await eslint.lintText(code, { filePath });
  } catch (err) {
    // lintText сам бросает исключение при неподдерживаемом расширении и т.п.
    process.stdout.write(JSON.stringify({ valid: false, fatal: true, errors: [String(err.message || err)] }));
    return;
  }

  const messages = (results[0] && results[0].messages) || [];

  // Защита от повторения того же бага молча: если ESLint файл ИГНОРИРУЕТ
  // (например, из-за расширения, которого нет в "files" выше), messages
  // будет содержать это как severity:1 warning, а errors — пустой массив,
  // что выглядело бы как "код валиден". Явно проверяем и падаем видимо.
  const ignoredMsg = messages.find((m) => m.ruleId === null && /file ignored/i.test(m.message || ""));
  if (ignoredMsg) {
    process.stdout.write(JSON.stringify({ valid: false, fatal: true, errors: [`lint.js внутренняя ошибка: ${ignoredMsg.message}`] }));
    return;
  }

  const fatalMsgs = messages.filter((m) => m.fatal || m.severity === 2);
  const errors = fatalMsgs.map((m) => `строка ${m.line}:${m.column} — ${m.message}`);

  process.stdout.write(JSON.stringify({ valid: fatalMsgs.length === 0, fatal: fatalMsgs.length > 0, errors }));
}

main().catch((err) => {
  process.stdout.write(JSON.stringify({ valid: false, fatal: true, errors: [String(err.message || err)] }));
  process.exit(0); // код возврата 0 намеренно — ошибка уже в JSON, Python читает stdout
});
