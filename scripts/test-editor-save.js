// Проверка сохранения в редакторе IDE: файл -> ✏️ (режим правки) -> правка -> 💾 -> файл на диске.
const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright', { paths: [path.join(__dirname, '..', 'e2e')] })
);

const BASE = 'https://neobrain.site';
const EMAIL = process.env.NB_EMAIL;
const PW = process.env.NB_PW;
const MARKER = 'save-check-' + Date.now();

(async () => {
  if (!EMAIL || !PW) { console.error('нужны NB_EMAIL/NB_PW'); process.exit(1); }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
  const posts = [];
  page.on('response', (r) => {
    if (r.url().includes('/file') && r.request().method() === 'PUT') posts.push(r.status());
  });

  await page.goto(`${BASE}/neobrain/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PW);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL(/\/(cabinet|dashboard)/, { timeout: 20000 }).catch(() => {});

  await page.goto(`${BASE}/neobrain/chat`, { waitUntil: 'commit', timeout: 45000 });
  await page.waitForSelector('.ide-file-item', { timeout: 40000 });
  await page.waitForTimeout(2000);

  const file = await page.evaluate(() => {
    const el = [...document.querySelectorAll('.ide-file-item')].find((e) => e.dataset.path);
    if (el) el.click();
    return el ? el.dataset.path : null;
  });
  console.log('файл:', file);
  await page.waitForTimeout(2000);

  // Включаем режим правки (кнопка ✏️), затем правим и сохраняем
  const edit = await page.evaluate(() => {
    const b = document.getElementById('ideEditBtn');
    if (!b) return 'нет ✏️';
    b.click();
    return 'ok';
  });
  console.log('режим правки:', edit);
  await page.waitForTimeout(500);

  const wrote = await page.evaluate((m) => {
    const w = document.querySelector('.CodeMirror');
    if (!w || !w.CodeMirror) return false;
    w.CodeMirror.setValue('<!-- ' + m + ' -->');
    const s = document.getElementById('ideSaveBtn');
    if (!s) return false;
    s.click();
    return true;
  }, MARKER);
  console.log('правка + клик 💾:', wrote);

  await page.waitForTimeout(3500);
  console.log('PUT-ответы:', JSON.stringify(posts));
  console.log('MARKER=' + MARKER);
  console.log('FILE=' + file);
  await browser.close();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
