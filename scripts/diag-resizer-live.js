#!/usr/bin/env node
/**
 * Почему ручки IDE не тянутся на живом: какой элемент получает pointerdown
 * в их точке, какие z-index у панелей, доходят ли события до ручки.
 */
const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] })
);
const BASE = process.env.NB_BASE || 'https://neobrain.site';
const EMAIL = process.env.NB_EMAIL;
const PW = process.env.NB_PW;

(async () => {
  if (!EMAIL || !PW) { console.error('нужны NB_EMAIL/NB_PW'); process.exit(1); }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, ignoreHTTPSErrors: true });

  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20000 }).catch(() => {});
  await page.goto(`${BASE}/neobrain/chat`, { waitUntil: 'commit', timeout: 45000 });
  await page.waitForSelector('.ide-layout', { timeout: 30000 });
  await page.waitForTimeout(1500);

  const info = await page.evaluate(() => {
    const desc = (el) => el ? `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className ? '.' + String(el.className).split(' ').filter(Boolean).slice(0, 3).join('.') : ''}` : 'null';
    const out = { handles: [], panes: [] };
    for (const h of document.querySelectorAll('.ide-resizer')) {
      const r = h.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + 200);
      const top = document.elementFromPoint(cx, cy);
      const cs = getComputedStyle(h);
      out.handles.push({
        col: h.dataset.col,
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        point: { cx, cy },
        elementAtPoint: desc(top),
        isHandleItself: top === h || (top && h.contains(top)),
        zIndex: cs.zIndex, pointerEvents: cs.pointerEvents, display: cs.display, visibility: cs.visibility,
      });
    }
    for (const sel of ['.ide-main', '.ide-explorer', '.ide-preview', '.ide-globalbar']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      out.panes.push({ sel, zIndex: cs.zIndex, position: cs.position, pointerEvents: cs.pointerEvents, rect: { x: Math.round(r.x), w: Math.round(r.width) } });
    }
    out.layout = (() => {
      const l = document.querySelector('.ide-layout');
      const cs = getComputedStyle(l);
      return { position: cs.position, overflow: cs.overflow, zIndex: cs.zIndex, chatVar: cs.getPropertyValue('--ide-chat-w').trim(), inlineStyle: l.getAttribute('style') };
    })();
    return out;
  });

  console.log(JSON.stringify(info, null, 2));

  // Проверяем, доходит ли сам pointerdown до ручки
  const fired = await page.evaluate(() => {
    const h = document.querySelector('.ide-resizer[data-col="chat"]');
    if (!h) return 'нет ручки';
    let got = 0;
    h.addEventListener('pointerdown', () => { got++; }, { once: true });
    const r = h.getBoundingClientRect();
    const ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 200, button: 0, pointerId: 1 });
    const target = document.elementFromPoint(r.left + 5, r.top + 200);
    // отправляем тому, кто реально сверху (как это делает браузер)
    target.dispatchEvent(ev);
    return { dispatchedTo: target ? target.className : null, handleGot: got };
  });
  console.log('pointerdown:', JSON.stringify(fired));

  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
