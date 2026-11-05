import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, "../docs/ui-audit-2026-11-06");
const SHOTS = path.join(OUT, "shots");
const BASE = process.env.AUDIT_BASE || "https://neobrain.site";
const PAGES = [
  ["home", `${BASE}/`],
  ["agent", `${BASE}/neobrain/agent`],
  ["ide", `${BASE}/neobrain/ide`],
  ["login", `${BASE}/neobrain/login`],
  ["plans", `${BASE}/neobrain/plans`],
  ["learn", `${BASE}/neobrain/learn`],
  ["games-home", "https://5mb2.ru/"],
  ["games-catalog", "https://5mb2.ru/games/catalog"],
];
const VIEWPORTS = [
  { name: "360", width: 360, height: 800 },
  { name: "390", width: 390, height: 844 },
  { name: "768", width: 768, height: 1024 },
  { name: "1440", width: 1440, height: 900 },
];

const INIT = () => {
  window.__audit = { cls: 0, tbt: 0, longTasks: 0, lcp: 0, fcp: 0 };
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) window.__audit.cls += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__audit.longTasks += 1;
        if (e.duration > 50) window.__audit.tbt += e.duration - 50;
      }
    }).observe({ type: "longtask", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      const arr = list.getEntries();
      const last = arr[arr.length - 1];
      if (last) window.__audit.lcp = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      const fcp = list.getEntries().find((e) => e.name === "first-contentful-paint");
      if (fcp) window.__audit.fcp = fcp.startTime;
    }).observe({ type: "paint", buffered: true });
  } catch {}
};

await fs.mkdir(SHOTS, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];

for (const vp of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  await context.addInitScript(INIT);
  for (const [name, url] of PAGES) {
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const badResponses = [];
    page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300)); });
    page.on("pageerror", (err) => pageErrors.push(String(err.message || err).slice(0, 300)));
    page.on("response", (r) => { if (r.status() >= 400) badResponses.push({ status: r.status(), url: r.url().slice(0, 250) }); });
    let navError = null;
    try {
      await page.goto(url, { waitUntil: "load", timeout: 45000 });
      await page.waitForTimeout(2200);
    } catch (e) {
      navError = String(e.message || e).slice(0, 300);
    }
    const data = await page.evaluate(() => {
      const vw = window.innerWidth;
      const visible = (el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
      };
      const all = [...document.querySelectorAll("body *")].filter(visible);
      const overflow = all
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.right > vw + 1 || r.left < -1;
        })
        .slice(0, 15)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            cls: String(el.className || "").slice(0, 90),
            id: el.id || "",
            left: Math.round(r.left),
            right: Math.round(r.right),
            text: String(el.textContent || "").trim().slice(0, 50),
          };
        });
      const tap = all
        .filter((el) => el.matches("a,button,input,select,textarea,[role=button],[onclick]"))
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 70), text: String(el.textContent || "").trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter((x) => x.w < 40 || x.h < 40)
        .slice(0, 20);
      const perf = window.__audit || {};
      const nav = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const css = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href);
      const inlineStyles = [...document.querySelectorAll("[style]")].length;
      const images = [...document.images];
      return {
        finalUrl: location.href,
        title: document.title,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        overflow,
        tap,
        cls: Number(perf.cls || 0),
        tbtMs: Math.round(Number(perf.tbt || 0)),
        longTasks: Number(perf.longTasks || 0),
        lcpMs: Math.round(Number(perf.lcp || 0)),
        fcpMs: Math.round(Number(perf.fcp || 0)),
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadMs: nav ? Math.round(nav.loadEventEnd) : null,
        resources: resources.length,
        css,
        inlineStyles,
        images: images.length,
        brokenImages: images.filter((i) => i.complete && i.naturalWidth === 0).length,
        bodyFont: getComputedStyle(document.body).fontFamily,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    }).catch((e) => ({ evalError: String(e.message || e) }));
    const record = {
      page: name,
      viewport: vp.name,
      url,
      ...data,
      navError,
      consoleErrors,
      pageErrors,
      badResponses: badResponses.slice(0, 15),
    };
    results.push(record);
    if (vp.name === "360" || vp.name === "1440") {
      await page.screenshot({ path: path.join(SHOTS, `${name}-${vp.name}.png`), fullPage: false }).catch(() => {});
    }
    await page.close();
    console.log(`${name} ${vp.name}: scroll=${record.scrollWidth}/${record.clientWidth} overflow=${record.overflow?.length || 0} tap=${record.tap?.length || 0} lcp=${record.lcpMs} tbt=${record.tbtMs} errors=${(record.consoleErrors?.length || 0) + (record.pageErrors?.length || 0)}`);
  }
  await context.close();
}
await browser.close();
await fs.writeFile(path.join(OUT, "runtime.json"), JSON.stringify(results, null, 2));

const summary = VIEWPORTS.map((vp) => {
  const rows = results.filter((r) => r.viewport === vp.name);
  return {
    viewport: vp.name,
    pages: rows.length,
    overflowPages: rows.filter((r) => (r.overflow?.length || 0) > 0).map((r) => r.page),
    tapPages: rows.filter((r) => (r.tap?.length || 0) > 0).map((r) => r.page),
    consolePages: rows.filter((r) => (r.consoleErrors?.length || 0) > 0).map((r) => r.page),
    badResponses: rows.reduce((s, r) => s + (r.badResponses?.length || 0), 0),
    avgLcp: Math.round(rows.reduce((s, r) => s + (r.lcpMs || 0), 0) / rows.length),
    avgTbt: Math.round(rows.reduce((s, r) => s + (r.tbtMs || 0), 0) / rows.length),
  };
});
await fs.writeFile(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
