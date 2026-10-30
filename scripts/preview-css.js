#!/usr/bin/env node
/**
 * Предпросмотр локального CSS на живой странице (без деплоя).
 * Логинится, подставляет содержимое app-shell.css и снимает экраны.
 *
 * Запуск: NB_EMAIL=... NB_PW=... node scripts/preview-css.js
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
const CSS_PATH = path.join(__dirname, '..', 'neobrain', 'services', 'web', 'src', 'public', 'neobrain', 'css', 'app-shell.css');

const PAGES = [
  { url: '/neobrain/dashboard', name: 'design-dashboard' },
  { url: '/neobrain/chat', name: 'design-chat' },
];

(async () => {
  if (!EMAIL || !PW) { console.error('Нужны NB_EMAIL и NB_PW'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const css = fs.readFileSync(CSS_PATH, 'utf8');

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20000 }).catch(() => {});
  console.log('залогинены, URL:', page.url());

  for (const p of PAGES) {
    await page.goto(BASE + p.url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    await page.addStyleTag({ content: css });
    await page.waitForTimeout(350);
    const m = await page.evaluate(() => {
      const s = document.querySelector('.app-search');
      const b = document.querySelector('.app-topbar');
      if (!s || !b) return null;
      const sr = s.getBoundingClientRect(), br = b.getBoundingClientRect();
      return {
        searchH: Math.round(sr.height),
        searchY: Math.round(sr.y),
        barH: Math.round(br.height),
        overflow: Math.round(Math.max(0, br.top - sr.top) + Math.max(0, sr.bottom - br.bottom)),
        docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    console.log(p.name, '→', JSON.stringify(m));
    await page.screenshot({ path: path.join(OUT, `${p.name}.png`) });
  }

  await browser.close();
  console.log('\nскриншоты в docs/audit-shots/design-*.png');
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
