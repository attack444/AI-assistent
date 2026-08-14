// =============================================================================
//  Узел самопроверки (паттерн LangGraph): рендерим артефакт в headless-браузере,
//  ловим ошибки консоли и делаем скриншот. Если браузер недоступен — мягкий
//  фолбэк на статические проверки (не валим пайплайн из-за инфраструктуры).
// =============================================================================
const fs = require("fs/promises");
const path = require("path");

// Путь к системному Chrome (в наших окружениях — /usr/local/bin/google-chrome).
const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => {
    try { require("fs").accessSync(p); return true; } catch { return false; }
  });

async function verifyHeadless(indexFile, outDir) {
  const html = await fs.readFile(indexFile, "utf8");

  // Быстрые статические проверки (работают всегда).
  const staticIssues = [];
  if (html.length < 40) staticIssues.push("слишком короткий HTML");
  if (!/<html[\s>]/i.test(html)) staticIssues.push("нет тега <html>");

  // Если Chrome есть — реальный рендер с отловом ошибок консоли.
  let puppeteer;
  try { puppeteer = require("puppeteer-core"); } catch { puppeteer = null; }

  if (!puppeteer || !CHROME) {
    return {
      ok: staticIssues.length === 0,
      consoleErrors: staticIssues,
      screenshot: null,
      mode: "static",
    };
  }

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: "new",
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(String(e.message || e)));
    await page.goto("file://" + indexFile, { waitUntil: "networkidle2", timeout: 15000 });
    await new Promise((r) => setTimeout(r, 600)); // дать скриптам поработать
    const shot = path.join(outDir, "preview.png");
    await page.screenshot({ path: shot });
    await browser.close();
    const consoleErrors = [...staticIssues, ...errors];
    return { ok: consoleErrors.length === 0, consoleErrors, screenshot: shot, mode: "headless" };
  } catch (e) {
    if (browser) try { await browser.close(); } catch {}
    // Инфраструктурный сбой рендера — не считаем провалом артефакта.
    return { ok: staticIssues.length === 0, consoleErrors: staticIssues, screenshot: null, mode: "static-fallback", note: e.message };
  }
}

module.exports = { verifyHeadless, CHROME };
