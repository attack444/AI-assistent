// =============================================================================
//  Рыночный бенчмарк SEO-услуг: публичные страницы цен конкурентов.
//  Не является нашей ценой — только ориентир «сколько рынок просит».
// =============================================================================
const fs = require("fs/promises");
const path = require("path");
const config = require("./config");
const { fetchPublic } = require("./utils/ssrf");

const FILE = () => path.join(config.sitesRoot, ".seo-market.json");
const SOURCES = [
  // Только автоматизированные SEO-платформы, без ручных агентств.
  "https://pr-cy.ru/news/p/10268-obnovlenie-modulya-proverki-pozitsiy-i-novye-tseny-na-servis-pr-cy",
  "https://seopult.ru/",
];

function strip(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pricesFrom(text) {
  const out = [];
  const re = /(?:от\s*)?(\d{1,3}(?:[ \u00a0]\d{3})+(?:[.,]\d+)?|\d{4,6}(?:[.,]\d+)?)\s*(?:₽|руб(?:\.|лей)?)/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const n = Number(m[1].replace(/[ \u00a0]/g, "").replace(",", "."));
    if (n >= 1000 && n <= 1000000) out.push(n);
  }
  return out;
}

async function collect() {
  const sources = [];
  for (const url of SOURCES) {
    try {
      const r = await fetchPublic(url, { timeoutMs: 12000, redirects: 3 });
      const html = await r.text();
      const prices = pricesFrom(strip(html));
      sources.push({ url, status: r.status, prices: [...new Set(prices)].slice(0, 20), count: prices.length });
    } catch (e) {
      sources.push({ url, error: String(e.message || e).slice(0, 160), prices: [], count: 0 });
    }
  }
  const all = sources.flatMap((s) => s.prices);
  all.sort((a, b) => a - b);
  const median = all.length ? all[Math.floor(all.length / 2)] : null;
  const data = { updatedAt: new Date().toISOString(), medianRub: median, sample: all.length, sources };
  await fs.writeFile(FILE(), JSON.stringify(data, null, 2)).catch(() => {});
  return data;
}

async function get() {
  try { return JSON.parse(await fs.readFile(FILE(), "utf8")); } catch (e) { return null; }
}

module.exports = { collect, get, SOURCES };
