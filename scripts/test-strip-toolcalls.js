// Проверка фильтра вызовов инструментов из текста ответа (diff-render.js)
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(
  path.join(__dirname, '..', 'neobrain/services/web/src/public/neobrain/js/diff-render.js'),
  'utf8'
);
const m = src.match(/function stripToolCalls[\s\S]*?\n  \}/);
if (!m) { console.error('функция не найдена'); process.exit(1); }
const stripToolCalls = eval('(' + m[0] + ')');

const cases = [
  ['строкой JSON между текстом',
    'Понял — добавил поле.\n\n{"tool": "read_file", "args": {"path": "index.html"}}\n\nГотово.',
    (s) => !s.includes('"tool"') && s.includes('Понял') && s.includes('Готово')],
  ['JSON без пробелов',
    'Текст\n{"tool":"write_file","args":{"path":"a.html"}}\nКонец',
    (s) => !s.includes('"tool"') && s.includes('Конец')],
  ['в блоке ```json',
    'Смотри:\n```json\n{"tool": "list_files", "args": {}}\n```\nДальше',
    (s) => !s.includes('"tool"') && s.includes('Смотри') && s.includes('Дальше')],
  ['чистый текст не ломается',
    'Обычный ответ\nсо списком: 1, 2, 3',
    (s) => s.includes('Обычный ответ') && s.includes('со списком')],
  ['пустой вход', '', (s) => s === ''],
];

let ok = 0;
for (const [name, input, check] of cases) {
  const out = stripToolCalls(input);
  const pass = check(out);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  →  ${JSON.stringify(out)}`);
  if (pass) ok++;
}
console.log(`\n${ok}/${cases.length} проверок пройдено`);
process.exit(ok === cases.length ? 0 : 1);
