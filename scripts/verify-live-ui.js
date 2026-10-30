#!/usr/bin/env node
/**
 * Проверка живого интерфейса после релиза: шапка/поиск и ручки IDE.
 * Запуск: NB_EMAIL=... NB_PW=... node scripts/verify-live-ui.js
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

(async () => {
  if (!EMAIL || !PW) { console.error('Нужны NB_EMAIL и NB_PW'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20000 }).catch(() => {});
  console.log('логин:', page.url());

  // --- 1. Шапка и поиск ---
  await page.goto(`${BASE}/neobrain/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-topbar', { timeout: 15000 });
  await page.waitForTimeout(700);
  const bar = await page.evaluate(() => {
    const s = document.querySelector('.app-search');
    const b = document.querySelector('.app-topbar');
    const sr = s.getBoundingClientRect(), br = b.getBoundingClientRect();
    const cs = getComputedStyle(s.querySelector('input'));
    return {
      searchH: Math.round(sr.height),
      overflow: Math.round(Math.max(0, br.top - sr.top) + Math.max(0, sr.bottom - br.bottom)),
      textAlign: cs.textAlign,
      docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      version: [...document.querySelectorAll('link[rel=stylesheet]')].map(l => l.href.split('/').pop()).find(h => h.startsWith('app-shell')),
    };
  });
  console.log('шапка:', JSON.stringify(bar));

  // --- 2. IDE: ручки ---
  await page.goto(`${BASE}/neobrain/chat`, { waitUntil: 'commit', timeout: 45000 });
  await page.waitForSelector('.ide-layout', { timeout: 30000 });
  await page.waitForTimeout(1500);

  const handles = await page.$$('.ide-resizer');
  const widths = await page.evaluate(() => {
    const g = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().width) : null; };
    const cs = getComputedStyle(document.querySelector('.ide-layout'));
    return { chat: g('.ide-main'), explorer: g('.ide-explorer'), preview: g('.ide-preview'), varChat: cs.getPropertyValue('--ide-chat-w').trim() };
  });
  console.log('IDE: ручек =', handles.length, '| ширины:', JSON.stringify(widths));

  if (handles.length) {
    const h = await page.$('.ide-resizer[data-col="chat"]');
    const box = await h.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 220);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 110, box.y + 220, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => Math.round(document.querySelector('.ide-main').getBoundingClientRect().width));
    console.log('IDE: после перетаскивания чат =', after, '(было', widths.chat + ')');
    await page.screenshot({ path: path.join(OUT, 'live-chat-resized.png') });
  }
  await page.screenshot({ path: path.join(OUT, 'live-dashboard.png') });
  console.log('скриншоты: docs/audit-shots/live-dashboard.png, live-chat-resized.png');
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
