#!/usr/bin/env node
/**
 * Проверка фикса строки поиска «до/после» на живом сайте.
 *
 * На сайте сейчас старый CSS, поэтому новый набор правил вставляется в
 * страницу через addStyleTag — это ровно то, что получится после деплоя.
 * Сравниваем геометрию: до фикса .app-search выходил за шапку (y=-8, h=72).
 *
 * Запуск: NB_EMAIL=... NB_PW=... node scripts/verify-search-fix.js
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(
  require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] })
);

const BASE = process.env.NB_BASE || 'https://neobrain.site';
const EMAIL = process.env.NB_EMAIL;
const PW = process.env.NB_PW;
const OUT = path.join(__dirname, '..', 'docs', 'audit-shots');

const CSS = `
.app-topbar .app-search { height: 36px; box-sizing: border-box; padding: 0 10px; }
.app-topbar .app-search input, .app-topbar #appSearchInput {
  height: 100% !important; min-height: 0 !important; max-height: 100% !important;
  padding: 0 !important; margin: 0 !important; line-height: 1.2 !important;
  border: 0 !important; border-radius: 0 !important; background: transparent !important;
  box-shadow: none !important;
}`;

const measure = (page) =>
  page.evaluate(() => {
    const g = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { y: Math.round(r.y), h: Math.round(r.height), w: Math.round(r.width) };
    };
    const bar = document.querySelector('.app-topbar');
    const s = document.querySelector('.app-search');
    const barR = bar ? bar.getBoundingClientRect() : null;
    const sR = s ? s.getBoundingClientRect() : null;
    return {
      topbar: g('.app-topbar'),
      search: g('.app-search'),
      input: g('#appSearchInput'),
      // Выходит ли поиск за границы шапки (главный признак «кривизны»)
      overflowsTopbar:
        barR && sR ? Math.round(Math.max(0, barR.top - sR.top) + Math.max(0, sR.bottom - barR.bottom)) : null,
    };
  });

(async () => {
  if (!EMAIL || !PW) { console.error('Нужны NB_EMAIL и NB_PW'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: true });
  const page = await context.newPage();

  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await page.click('#loginForm button[type="submit"]');
  // Ждём именно ухода со страницы логина, иначе меряем пустую разметку.
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20000 }).catch(() => {});
  await page.goto(`${BASE}/neobrain/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-topbar', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  console.log('URL при замере:', page.url(), '| topbar найден:', !!(await page.$('.app-topbar')));

  const before = await measure(page);
  const bar = await page.$('.app-topbar');
  if (bar) await bar.screenshot({ path: path.join(OUT, 'search-before.png') });

  await page.addStyleTag({ content: CSS });
  await page.waitForTimeout(250);
  const after = await measure(page);
  if (bar) await bar.screenshot({ path: path.join(OUT, 'search-after.png') });

  console.log('ДО фикса:   ', JSON.stringify(before));
  console.log('ПОСЛЕ фикса:', JSON.stringify(after));
  console.log('\nвыход за шапку, px:  до =', before.overflowsTopbar, ' после =', after.overflowsTopbar);
  console.log('высота поиска, px:   до =', before.search && before.search.h, ' после =', after.search && after.search.h);
  console.log('\nскриншоты: docs/audit-shots/search-before.png / search-after.png');
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
