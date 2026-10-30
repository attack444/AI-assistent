// Проверка удаления старой рекламной плашки из HTML клиентских сайтов.
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(
  path.join(__dirname, '..', 'neobrain/services/worker/src/index.js'),
  'utf8'
);

// Берём регулярки ровно те, что в коде (чтобы тест не разошёлся с реализацией).
const re1 = /<!--\s*neobrain-watermark[^>]*-->[\s\S]*?<\/a>\s*/gi;
const re2 = /<a\b[^>]*neobrain-watermark[\s\S]*?<\/a>\s*/gi;

if (!src.includes('neobrain-watermark[^>]*-->')) {
  console.error('FAIL: в worker/src/index.js нет ожидаемой регулярки удаления');
  process.exit(1);
}

const real = `<body>
  <h1>Лендинг</h1>
  <!-- neobrain-watermark: добавлено автоматически при деплое (services/worker) -->
  <a href="https://neobrain.site/neobrain/uslugi" target="_blank" rel="noopener"
     style="position:fixed;right:16px;bottom:16px;">
    <span>🧠</span>
    <span>Этот сайт создан ИИ на <b>Neobrain.site</b> за 30 секунд.<br>Попробовать бесплатно →</span>
  </a>
</body>`;

const noMarker = `<body><h1>Кейс</h1><a href="https://neobrain.site" class="neobrain-watermark" style="position:fixed">Создан ИИ</a></body>`;

const clean = `<body><h1>Без плашки</h1></body>`;

const strip = (html) => html.replace(re1, '').replace(re2, '');

const cases = [
  ['реальная разметка с комментарием', real, (o) => !o.includes('neobrain-watermark') && !o.includes('за 30 секунд') && o.includes('Лендинг') && o.includes('</body>')],
  ['плашка без комментария', noMarker, (o) => !o.includes('neobrain-watermark') && o.includes('Кейс')],
  ['чистый html не меняется', clean, (o) => o === clean],
];

let ok = 0;
for (const [name, input, check] of cases) {
  const out = strip(input);
  const pass = check(out);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} → ${out.length} байт (было ${input.length})`);
  if (!pass) console.log('   получилось:', JSON.stringify(out.slice(0, 160)));
  if (pass) ok++;
}
console.log(`\n${ok}/${cases.length} проверок пройдено`);
process.exit(ok === cases.length ? 0 : 1);
