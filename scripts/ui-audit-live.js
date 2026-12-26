#!/usr/bin/env node
/**
 * Объективный замер вёрстки на живом сайте (Playwright).
 *
 * Считает не «на глаз», а числами: горизонтальное переполнение, элементы,
 * вылезающие за вьюпорт, слишком мелкие тапы, ошибки консоли/сети.
 * Скриншоты кладёт в docs/audit-shots/ — как доказательство для человека,
 * но вердикт принимается по метрикам.
 *
 * Запуск (из корня репозитория):
 *   node scripts/ui-audit-live.js
 *   node scripts/ui-audit-live.js --base https://neobrain.site --only /
 */
const path = require('node:path');
const fs = require('node:fs');

const { chromium } = require(
  require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] })
);

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = argOf('--base', 'https://neobrain.site');
const ONLY = argOf('--only', null);
const OUT = path.join(__dirname, '..', 'docs', 'audit-shots');

// Небольшой, но показательный набор: публичные страницы + вход.
const PAGES = [
  { path: '/', name: 'landing' },
  { path: '/neobrain/plans', name: 'plans' },
  { path: '/neobrain/seo-tools', name: 'seo-tools' },
  { path: '/neobrain/faq', name: 'faq' },
  { path: '/neobrain/learn', name: 'learn' },
  { path: '/neobrain/blog', name: 'blog' },
  { path: '/neobrain/login', name: 'login' },
];

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844, mobile: true },
  { name: 'desktop', width: 1440, height: 900, mobile: false },
];

const TAP_MIN = 40; // px, минимальный удобный размер тапа

async function measure(page, viewport) {
  return page.evaluate(
    ({ vw, vh, tapMin, checkTaps }) => {
      // На этой машине в браузер что-то внедряет рекламные div'ы прямо в body
      // (классы textAd / tgb-banner / advblock ...). Сервер и сеть отдают
      // чистый HTML, наши JS их не создают — это локальный инжектор
      // (антивирус/прокси/адваре). Для честного замера убираем их из DOM,
      // иначе они «вылезают за экран» и портят отчёт.
      const AD_RE = /(textAd|tgb-banner|rb-video-widget|pub_300x250|advblock|advertBlock|text-ads|text-ad|rb-slot|rb-floating)/i;
      let removedAds = 0;
      for (const el of Array.from(document.body ? document.body.children : [])) {
        if (AD_RE.test(String(el.className || ''))) {
          el.remove();
          removedAds++;
        }
      }

      const doc = document.documentElement;
      const overflowX = Math.max(doc.scrollWidth, document.body ? document.body.scrollWidth : 0) - vw;

      // Элементы, реально выходящие за вьюпорт по горизонтали.
      const offenders = [];
      for (const el of Array.from(document.querySelectorAll('body *'))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        const right = r.right - vw;
        const left = -r.left;
        if (right > 1 || left > 1) {
          const cls = (el.className && String(el.className).slice(0, 40)) || '';
          offenders.push({
            tag: el.tagName.toLowerCase(),
            cls,
            right: Math.round(right),
            left: Math.round(left),
            w: Math.round(r.width),
          });
        }
      }

      // Мелкие тапы проверяем ТОЛЬКО на мобильном: на десктопе ссылка в
      // 32px высотой — норма, а не баг.
      const smallTaps = [];
      if (checkTaps) {
        for (const el of Array.from(document.querySelectorAll('a, button, [role="button"], input[type="submit"]'))) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.width < tapMin || r.height < tapMin) {
            smallTaps.push({
              tag: el.tagName.toLowerCase(),
              text: (el.textContent || '').trim().slice(0, 24),
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        }
      }

      // Элементы, перекрывающие первый экран (fixed/sticky) — частая причина
      // «кривого» вида на мобильном.
      const fixed = [];
      for (const el of Array.from(document.querySelectorAll('body *'))) {
        const style = getComputedStyle(el);
        if (style.position !== 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (r.height === 0) continue;
        fixed.push({ tag: el.tagName.toLowerCase(), h: Math.round(r.height), top: Math.round(r.top) });
      }

      return {
        overflowX,
        offenders: offenders.slice(0, 12),
        offendersTotal: offenders.length,
        smallTaps: smallTaps.slice(0, 12),
        smallTapsTotal: smallTaps.length,
        fixed: fixed.slice(0, 6),
        removedAds,
        title: document.title.slice(0, 70),
      };
    },
    { vw: viewport.width, vh: viewport.height, tapMin: TAP_MIN, checkTaps: !!viewport.mobile }
  );
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const results = [];

  const list = ONLY ? PAGES.filter((p) => p.path === ONLY) : PAGES;

  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      ignoreHTTPSErrors: true,
    });

    for (const p of list) {
      const page = await ctx.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const badResponses = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 120)); });
      page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 120)));
      page.on('response', (r) => {
        if (r.status() >= 400) badResponses.push(`${r.status()} ${new URL(r.url()).pathname.slice(0, 60)}`);
      });

      const url = BASE + p.path;
      let status = 0;
      try {
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        status = resp ? resp.status() : 0;
        await page.waitForTimeout(700); // дать шрифтам/скриптам устояться
        const m = await measure(page, vp);
        const shot = path.join(OUT, `${p.name}-${vp.name}.png`);
        await page.screenshot({ path: shot, fullPage: false });
        results.push({
          page: p.path, vp: vp.name, status, ...m,
          consoleErrors: consoleErrors.slice(0, 4),
          pageErrors: pageErrors.slice(0, 4),
          badResponses: [...new Set(badResponses)].slice(0, 5),
          shot: path.relative(path.join(__dirname, '..'), shot),
        });
      } catch (e) {
        results.push({ page: p.path, vp: vp.name, status, error: String(e.message).slice(0, 120) });
      }
      await page.close();
    }
    await ctx.close();
  }

  await browser.close();

  // --- Отчёт: сначала проблемные, потом чистые ---
  const bad = results.filter(
    (r) => r.error || r.overflowX > 1 || r.offendersTotal > 0 || r.smallTapsTotal > 0 ||
      (r.consoleErrors && r.consoleErrors.length) || (r.pageErrors && r.pageErrors.length) ||
      (r.badResponses && r.badResponses.length)
  );
  const good = results.filter((r) => !bad.includes(r));

  console.log(`\nПроверено: ${results.length} (${list.length} страниц × ${VIEWPORTS.length} вьюпорта) на ${BASE}\n`);

  for (const r of bad) {
    console.log(`⛔ ${r.page} [${r.vp}] status=${r.status}`);
    if (r.error) { console.log(`   ошибка: ${r.error}`); continue; }
    if (r.overflowX > 1) console.log(`   overflowX: +${r.overflowX}px (есть горизонтальный скролл)`);
    if (r.offendersTotal) {
      console.log(`   вылезают за экран: ${r.offendersTotal}`);
      for (const o of r.offenders.slice(0, 5)) {
        console.log(`     <${o.tag} class="${o.cls}"> right=+${o.right} left=+${o.left} w=${o.w}`);
      }
    }
    if (r.smallTapsTotal) {
      console.log(`   мелкие тапы (<${TAP_MIN}px): ${r.smallTapsTotal}`);
      for (const t of r.smallTaps.slice(0, 4)) console.log(`     <${t.tag}> "${t.text}" ${t.w}×${t.h}`);
    }
    if (r.consoleErrors.length) console.log(`   console.error: ${r.consoleErrors.slice(0, 3).join(' | ')}`);
    if (r.pageErrors.length) console.log(`   pageerror: ${r.pageErrors.slice(0, 3).join(' | ')}`);
    if (r.badResponses.length) console.log(`   HTTP≥400: ${r.badResponses.join(', ')}`);
    if (r.shot) console.log(`   скриншот: ${r.shot}`);
  }

  if (good.length) {
    console.log(`\n✅ Без замечаний по метрикам: ${good.map((r) => `${r.page}[${r.vp}]`).join(', ')}`);
  }
  console.log(`\nСкриншоты: docs/audit-shots/`);
  console.log(`Проблемных прогонов: ${bad.length} из ${results.length}`);
})();
