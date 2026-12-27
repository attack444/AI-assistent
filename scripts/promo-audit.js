#!/usr/bin/env node
// Промо-аудит живого сайта: мета, OG, микроразметка, аналитика, favicon,
// robots/sitemap, коды ключевых страниц. Только чтение.
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] }));

const BASE = 'https://neobrain.site';
const PAGES = [
  '/', '/neobrain/agent', '/neobrain/plans', '/neobrain/examples', '/neobrain/faq',
  '/neobrain/about', '/neobrain/blog', '/neobrain/seo-tools', '/neobrain/learn',
  '/neobrain/guides/first-apk', '/neobrain/login', '/neobrain/oferta', '/neobrain/privacy',
  '/neobrain/refund', '/neobrain/requisites', '/neobrain/help', '/neobrain/seo-case',
];

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ baseURL: BASE, ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const rows = [];

  for (const p of PAGES) {
    let status = 0;
    try {
      const nav = await page.goto(p, { waitUntil: 'domcontentloaded', timeout: 45000 });
      status = nav ? nav.status() : 0;
    } catch (e) { rows.push({ path: p, status: 'ERR' }); continue; }
    const data = await page.evaluate(() => {
      const q = (sel, attr) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        return attr ? (el.getAttribute(attr) || null) : (el.textContent || '').trim();
      };
      const metas = {};
      for (const m of document.querySelectorAll('meta')) {
        const key = m.getAttribute('name') || m.getAttribute('property') || '';
        if (key) metas[key] = m.getAttribute('content') || '';
      }
      const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => {
        try { return JSON.parse(s.textContent)['@type'] || JSON.parse(s.textContent)['@graph']?.map(g => g['@type']) || '?'; } catch { return 'invalid-json'; }
      });
      return {
        title: q('title'),
        canonical: q('link[rel="canonical"]', 'href'),
        desc: metas['description'] || null,
        ogTitle: metas['og:title'] || null,
        ogDesc: metas['og:description'] || null,
        ogImage: metas['og:image'] || null,
        ogType: metas['og:type'] || null,
        ogSite: metas['og:site_name'] || null,
        twitter: metas['twitter:card'] || null,
        favicon: q('link[rel="icon"]', 'href') || q('link[rel="shortcut icon"]', 'href'),
        appleIcon: q('link[rel="apple-touch-icon"]', 'href'),
        manifest: q('link[rel="manifest"]', 'href'),
        metrika: !!document.querySelector('script[src*="mc.yandex"], script[src*="metrika"]') || (document.documentElement.innerHTML.includes('ym(')),
        ld,
        h1: document.querySelectorAll('h1').length,
        robotsMeta: metas['robots'] || null,
      };
    });
    rows.push({ path: p, status, ...data });
  }

  // Служебные: robots.txt, sitemap, manifest, 404-страница, og-картинка.
  const extra = [];
  for (const u of ['/robots.txt', '/sitemap.xml', '/manifest.json', '/favicon.ico', '/definitely-not-a-page-404']) {
    try {
      const r = await ctx.request.get(u, { timeout: 20000 });
      extra.push({ url: u, status: r.status(), ct: r.headers()['content-type'] || '' });
    } catch (e) { extra.push({ url: u, status: 'ERR' }); }
  }

  const out = { generatedAt: new Date().toISOString(), rows, extra };
  const outFile = path.join(__dirname, '..', 'docs', 'audit-shots', 'promo-audit.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2), 'utf8');

  console.log('=== ПРОМО-АУДИТ ===');
  for (const r of rows) {
    const issues = [];
    if (r.status !== 200) issues.push(`HTTP ${r.status}`);
    if (!r.title || r.title.length < 30 || r.title.length > 65) issues.push(`title ${r.title ? r.title.length : 0} симв`);
    if (!r.desc || r.desc.length > 165) issues.push(`desc ${r.desc ? r.desc.length : 0} симв`);
    if (!r.ogImage) issues.push('нет og:image');
    if (!r.ogType) issues.push('нет og:type');
    if (!r.twitter) issues.push('нет twitter:card');
    if (!r.favicon) issues.push('нет favicon');
    if (!r.metrika) issues.push('нет Метрики');
    if (r.h1 !== 1) issues.push(`h1=${r.h1}`);
    console.log(`${issues.length ? '❌' : '✅'} ${r.path.padEnd(28)} ${issues.join(' · ') || 'ok'}`);
  }
  console.log('--- служебные ---');
  for (const e of extra) console.log(`  ${e.url}: ${e.status} (${e.ct})`);
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
