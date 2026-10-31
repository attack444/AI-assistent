// Проверка редактора IDE: клик по реальному файлу (с data-path), редактирование, сохранение.
const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] })
);

const BASE = 'https://neobrain.site';
const EMAIL = process.env.NB_EMAIL;
const PW = process.env.NB_PW;

(async () => {
  if (!EMAIL || !PW) { console.error('нужны NB_EMAIL/NB_PW'); process.exit(1); }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });

  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20000 }).catch(() => {});

  await page.goto(`${BASE}/neobrain/chat`, { waitUntil: 'commit', timeout: 45000 });
  await page.waitForSelector('.ide-file-item', { timeout: 30000 });
  await page.waitForTimeout(1500);

  const items = await page.evaluate(() =>
    [...document.querySelectorAll('.ide-file-item')].map((e) => ({
      path: e.dataset.path || '',
      text: e.textContent.trim().slice(0, 40),
    }))
  );
  console.log('элементы проводника:', JSON.stringify(items));

  const target = items.find((i) => i.path);
  if (!target) { console.log('НЕТ элементов с data-path'); await browser.close(); process.exit(2); }
  console.log('открываю файл:', target.path);

  // Кликаем по конкретному элементу через evaluate (без проблем с кавычками в селекторе)
  await page.evaluate((p) => {
    const el = [...document.querySelectorAll('.ide-file-item')].find((e) => e.dataset.path === p);
    if (el) el.click();
  }, target.path);
  await page.waitForTimeout(2500);

  const st = await page.evaluate(() => {
    const pane = document.getElementById('ideEditorPane');
    const wrap = document.querySelector('.CodeMirror');
    const cm = wrap && wrap.CodeMirror;
    const save = document.getElementById('ideSaveBtn');
    return {
      paneVisible: pane ? !pane.hidden : false,
      cm: !!cm,
      readOnly: cm ? cm.getOption('readOnly') : null,
      saveVisible: save ? save.offsetParent !== null : false,
      name: (document.getElementById('ideEditorFileName') || {}).textContent,
    };
  });
  console.log('состояние редактора:', JSON.stringify(st));

  const MARKER = 'editor-check-' + Date.now();
  if (st.cm) {
    await page.evaluate((m) => {
      const w = document.querySelector('.CodeMirror');
      w.CodeMirror.setValue('<!-- ' + m + ' -->');
      const b = document.getElementById('ideSaveBtn');
      if (b) b.click();
    }, MARKER);
    await page.waitForTimeout(2500);
    console.log('MARKER=' + MARKER);
    console.log('FILE=' + target.path);
  }
  await page.screenshot({ path: path.join(__dirname, '..', 'docs', 'audit-shots', 'live-editor.png') });
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
