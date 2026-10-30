// Внутренний сервис визуальной проверки (только docker0).
// Playwright живёт на хосте, web-контейнер обращается к 172.17.0.1:7100.
const http = require("http");
const { chromium } = require("/opt/ai-helper/e2e/node_modules/playwright");

const ALLOW = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && (x.hostname === "neobrain.site" || x.hostname.endsWith(".neobrain.site") || x.hostname === "www.neobrain.site");
  } catch { return false; }
};

let browserPromise = null;
function browser() {
  if (!browserPromise) browserPromise = chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  return browserPromise;
}

async function check(url) {
  if (!ALLOW(url)) throw new Error("URL не разрешён");
  const b = await browser();
  const out = [];
  for (const vp of [{ name: "desktop", width: 1366, height: 900 }, { name: "mobile", width: 390, height: 844 }]) {
    const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errors = [];
    const failed = [];
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
    p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    p.on("requestfailed", (r) => failed.push((r.url() || "").slice(0, 160)));
    await p.goto(url, { waitUntil: "load", timeout: 30000 });
    await p.waitForTimeout(500);
    const metrics = await p.evaluate(() => {
      const imgs = [...document.images];
      return {
        title: document.title,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        brokenImages: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
        images: imgs.length,
        textLength: (document.body.innerText || "").trim().length,
        h1: document.querySelector("h1") ? document.querySelector("h1").innerText.trim().slice(0, 160) : null,
      };
    });
    const shot = await p.screenshot({ fullPage: false });
    out.push({ viewport: vp, metrics, errors: [...new Set(errors)].slice(0, 10), failed: [...new Set(failed)].slice(0, 10), screenshot: shot.toString("base64") });
    await ctx.close();
  }
  return { url, checkedAt: new Date().toISOString(), views: out };
}

http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/check") { res.writeHead(404); return res.end("not found"); }
  let body = "";
  req.on("data", (c) => { body += c; if (body.length > 20000) req.destroy(); });
  req.on("end", async () => {
    try {
      const d = JSON.parse(body || "{}");
      const data = await check(String(d.url || ""));
      const json = JSON.stringify(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(json);
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: e.message.slice(0, 300) }));
    }
  });
}).listen(7100, "0.0.0.0", () => console.log("[visual] listening 172.17.0.1:7100"));
