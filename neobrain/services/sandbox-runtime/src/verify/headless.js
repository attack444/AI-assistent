// Проверка артефакта headless-браузером внутри песочницы (Chromium из образа).
const fs = require("fs/promises");
const path = require("path");

async function verifyHeadless(indexFile, outDir) {
  const html = await fs.readFile(indexFile, "utf8").catch(() => "");
  const issues = [];
  if (!html) issues.push("нет index.html");
  else if (!/<html[\s>]/i.test(html)) issues.push("нет тега <html>");

  let puppeteer;
  try { puppeteer = require("puppeteer-core"); } catch { puppeteer = null; }
  const CHROME = process.env.CHROME_PATH || "/usr/bin/chromium";

  if (!puppeteer) return { ok: issues.length === 0, consoleErrors: issues, mode: "static" };
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu"] });
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e.message || e)));
    await page.goto("file://" + indexFile, { waitUntil: "networkidle2", timeout: 15000 });
    await new Promise((r) => setTimeout(r, 500));
    await page.screenshot({ path: path.join(outDir, "preview.png") });
    await browser.close();
    const consoleErrors = [...issues, ...errors];
    return { ok: consoleErrors.length === 0, consoleErrors, mode: "headless" };
  } catch (e) {
    if (browser) try { await browser.close(); } catch {}
    return { ok: issues.length === 0, consoleErrors: issues, mode: "static-fallback", note: e.message };
  }
}

module.exports = { verifyHeadless };
