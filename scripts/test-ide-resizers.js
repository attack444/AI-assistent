#!/usr/bin/env node
/**
 * Функциональный тест перетаскивания границ IDE — без прода и без сборки.
 *
 * Собирает локальный стенд с теми же CSS-переменными и той же сеткой, что в
 * chat.ejs, подключает настоящие app-shell.css и ide-resizers.js, затем в
 * Chromium: тянет ручку мышью, проверяет клавиатуру, двойной клик и clamp.
 *
 * Запуск: node scripts/test-ide-resizers.js
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { chromium } = require(
  require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] })
);

const ROOT = path.join(__dirname, '..');
const CSS = fs.readFileSync(path.join(ROOT, 'neobrain/services/web/src/public/neobrain/css/app-shell.css'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'neobrain/services/web/src/public/neobrain/js/ide-resizers.js'), 'utf8');

const HARNESS = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  :root { --bg:#f8fafc; --panel:#fff; --line:#e2e8f0; --ink:#0f172a; --muted:#64748b; --brand:#635bff; --brand2:#8b5cf6; --badge-bg:#f1f5f9; }
  body { margin:0; }
  /* Та же сетка и те же переменные, что в chat.ejs */
  .ide-layout {
    position: fixed; inset: 0; margin: 0; height: 100dvh;
    display: grid;
    grid-template-columns: var(--ide-chat-w, 380px) var(--ide-explorer-w, 290px) minmax(0, 1fr);
    grid-template-rows: 54px minmax(0, 1fr);
    gap: 10px; padding: 0 10px 10px; box-sizing: border-box;
  }
  .ide-globalbar { grid-column: 1 / -1; grid-row: 1; background: var(--panel); border-bottom: 1px solid var(--line); }
  .ide-main, .ide-explorer, .ide-preview { grid-row: 2; min-width: 0; height: 100%; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
${CSS}
</style></head>
<body>
  <div class="ide-layout">
    <header class="ide-globalbar"></header>
    <div class="ide-main">chat</div>
    <div class="ide-explorer">explorer</div>
    <div class="ide-preview">preview</div>
  </div>
  <script>${JS}</script>
</body></html>`;

const tmp = path.join(os.tmpdir(), 'ide-resizer-harness.html');
fs.writeFileSync(tmp, HARNESS, 'utf8');

const width = (page, sel) =>
  page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().width), sel);

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('file://' + tmp.replace(/\\/g, '/'));
  await page.waitForTimeout(400);

  // 1. Ручки созданы и стоят по границам панелей
  const handles = await page.$$('.ide-resizer');
  check('созданы 2 ручки', handles.length === 2, `найдено ${handles.length}`);

  const main0 = await width(page, '.ide-main');
  const explorer0 = await width(page, '.ide-explorer');
  const preview0 = await width(page, '.ide-preview');

  const geo = await page.evaluate(() => {
    const b = document.querySelector('.ide-layout').getBoundingClientRect();
    const m = document.querySelector('.ide-main').getBoundingClientRect();
    const h = document.querySelector('.ide-resizer[data-col="chat"]').getBoundingClientRect();
    return { handleLeft: Math.round(h.left - b.left), mainRight: Math.round(m.right - b.left) };
  });
  check('ручка стоит на границе чата', Math.abs(geo.handleLeft - geo.mainRight) <= 8,
    `ручка x=${geo.handleLeft}, край чата x=${geo.mainRight}`);

  // 2. Перетаскивание мышью: чат шире на 120px
  const h1 = await page.$('.ide-resizer[data-col="chat"]');
  const box = await h1.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + 200, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const main1 = await width(page, '.ide-main');
  check('мышь: чат стал шире ~на 120px', Math.abs(main1 - main0 - 120) <= 14, `${main0} → ${main1}`);

  const preview1 = await width(page, '.ide-preview');
  check('превью ужалось на ту же величину', Math.abs((preview0 - preview1) - (main1 - main0)) <= 14,
    `${preview0} → ${preview1}`);

  // 3. Сохранение в localStorage
  const saved = await page.evaluate(() => localStorage.getItem('nb:ide:cols'));
  check('ширины сохранены в localStorage', !!saved, String(saved).slice(0, 60));

  // 4. Перезагрузка — ширина восстановилась
  await page.reload();
  await page.waitForTimeout(400);
  const main2 = await width(page, '.ide-main');
  check('после перезагрузки ширина восстановлена', Math.abs(main2 - main1) <= 6, `${main1} → ${main2}`);

  // 5. Двойной клик — сброс к 380
  const h2 = await page.$('.ide-resizer[data-col="chat"]');
  await h2.dblclick();
  await page.waitForTimeout(200);
  const main3 = await width(page, '.ide-main');
  check('двойной клик сбрасывает к 380px', Math.abs(main3 - 380) <= 3, `${main3}px`);

  // 6. Клавиатура: стрелка вправо на 16px
  await page.focus('.ide-resizer[data-col="chat"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  const main4 = await width(page, '.ide-main');
  check('клавиатура: +16px', Math.abs(main4 - main3 - 16) <= 3, `${main3} → ${main4}`);

  // 7. Двойной клик по второй ручке — сброс проводника к 290
  const h3 = await page.$('.ide-resizer[data-col="explorer"]');
  const b3 = await h3.boundingBox();
  await page.mouse.move(b3.x + b3.width / 2, b3.y + 200);
  await page.mouse.down();
  await page.mouse.move(b3.x + b3.width / 2 + 100, b3.y + 200, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const ex1 = await width(page, '.ide-explorer');
  await (await page.$('.ide-resizer[data-col="explorer"]')).dblclick();
  await page.waitForTimeout(200);
  const ex2 = await width(page, '.ide-explorer');
  check('проводник тянется и сбрасывается', ex1 > explorer0 + 50 && Math.abs(ex2 - 290) <= 3,
    `${explorer0} → ${ex1} → ${ex2}`);

  // 8. Clamp: тянем чат далеко влево — не меньше 300
  const h4 = await page.$('.ide-resizer[data-col="chat"]');
  const b4 = await h4.boundingBox();
  await page.mouse.move(b4.x + b4.width / 2, b4.y + 200);
  await page.mouse.down();
  await page.mouse.move(5, b4.y + 200, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const main5 = await width(page, '.ide-main');
  check('нельзя схлопнуть чат (<300px)', main5 >= 299, `${main5}px`);

  // 9. Превью не уже 320 при раздутом чате
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForTimeout(300);
  for (let i = 0; i < 6; i++) {
    await page.focus('.ide-resizer[data-col="chat"]');
    await page.keyboard.press('Shift+ArrowRight');
  }
  await page.waitForTimeout(200);
  const previewBig = await width(page, '.ide-preview');
  check('превью не сжимается ниже ~320px', previewBig >= 300, `${previewBig}px`);

  const failed = checks.filter((c) => !c.ok);
  console.log(`\nИтого: ${checks.length - failed.length}/${checks.length} проверок пройдено`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
