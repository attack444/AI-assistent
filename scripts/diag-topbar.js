#!/usr/bin/env node
/**
 * Диагностика шапки приложения под логином: где именно «кривая» строка поиска.
 * Логинится реальными кредами (из env), измеряет геометрию и клиппинг предков.
 *
 * Запуск:
 *   NB_EMAIL=... NB_PW=... node scripts/diag-topbar.js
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
  if (!EMAIL || !PW) {
    console.error('Нужны NB_EMAIL и NB_PW в окружении');
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();

  // Логин через обычную форму (куки и CSRF браузер сделает сам).
  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await Promise.all([
    page.waitForLoadState('networkidle').catch(() => {}),
    page.click('#loginForm button[type="submit"]'),
  ]);
  await page.waitForTimeout(1200);
  console.log('после логина URL:', page.url());

  await page.goto(`${BASE}/neobrain/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);

  const info = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        sel,
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        border: cs.border, radius: cs.borderRadius, padding: cs.padding, margin: cs.margin,
        height: cs.height, minHeight: cs.minHeight, display: cs.display, align: cs.alignItems,
        position: cs.position, overflow: cs.overflow, zIndex: cs.zIndex, background: cs.backgroundColor,
      };
    };

    // Кто обрезает: ищем предков с overflow != visible.
    const search = document.querySelector('.app-search');
    const clip = [];
    let n = search;
    while (n && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      if (cs.overflow !== 'visible' || cs.overflowY !== 'visible' || cs.overflowX !== 'visible') {
        const r = n.getBoundingClientRect();
        clip.push({
          tag: n.tagName.toLowerCase(), cls: String(n.className || '').slice(0, 40),
          overflow: `${cs.overflowX}/${cs.overflowY}`,
          rect: { y: Math.round(r.y), h: Math.round(r.height) },
        });
      }
      n = n.parentElement;
    }

    return {
      topbar: pick('.app-topbar'),
      search: pick('.app-search'),
      searchParent: pick('.app-topbar-actions'),
      header_flex: (() => {
        const h = document.querySelector('.app-topbar');
        return h ? { children: h.children.length, firstChildTag: h.firstElementChild && h.firstElementChild.tagName } : null;
      })(),
      clip,
      viewport: { w: window.innerWidth, h: window.innerHeight, scrollY: window.scrollY },
    };
  });

  console.log(JSON.stringify(info, null, 2));

  // Кадр только шапки — чтобы видеть, как реально выглядит.
  const header = await page.$('.app-topbar');
  if (header) await header.screenshot({ path: path.join(OUT, 'diag-topbar.png') });

  await page.screenshot({ path: path.join(OUT, 'diag-dashboard.png') });
  console.log('\nскриншоты: docs/audit-shots/diag-topbar.png, diag-dashboard.png');

  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
