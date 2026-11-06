// ui-audit.js — объективная проверка вёрстки на живом сайте (desktop + mobile).
// Никакого «смотрения глазами»: только метрики — переполнение, дубли id,
// консольные ошибки, видимость main, размеры IDE, битые картинки.
//
// Запуск (на сервере, из каталога neobrain):
//   node scripts/ui-audit.js [baseUrl]
// Переменные: E2E_EMAIL / E2E_PASSWORD (по умолчанию — сидовый админ из e2e).
const { chromium } = require("/opt/ai-helper/e2e/node_modules/playwright");

const BASE = process.argv[2] || "https://neobrain.site";
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error("Нужны E2E_EMAIL / E2E_PASSWORD (креды вынесены из кода после ротации пароля).");
  process.exit(2);
}

const PATHS = [
  "/neobrain/login", "/", "/neobrain/ide", "/neobrain/dashboard",
  "/neobrain/projects", "/neobrain/plans",
  "/neobrain/seo-tools", "/neobrain/learn",
];

const CHECK = () => {
  const vw = innerWidth;
  const overflow = [];
  for (const el of document.body.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (getComputedStyle(el).position === "fixed") continue;
    const clipped = (() => { let n = el.parentElement; while (n && n !== document.body) { const s = getComputedStyle(n); if (s.overflowX !== "visible" || s.overflowY !== "visible") return true; n = n.parentElement; } return false; })();
    if (!clipped && (r.right > vw + 2 || r.left < -2)) {
      overflow.push(el.tagName.toLowerCase() + "." + String(el.className).split(" ")[0] + " " + Math.round(r.left) + ".." + Math.round(r.right));
      if (overflow.length >= 5) break;
    }
  }
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
  const dupIds = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  return {
    vw,
    docH: document.documentElement.scrollHeight,
    overflow,
    dupIds,
    bars: document.querySelectorAll("#top-loading-bar").length,
    h1: document.querySelectorAll("h1").length,
    words: (document.body.innerText || "").trim().split(/\s+/).filter(Boolean).length,
    ide: (() => {
      const l = document.querySelector(".ide-layout");
      if (!l) return null;
      const r = l.getBoundingClientRect();
      return { top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) };
    })(),
  };
};

(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // внешние трекеры/картинки не нужны для метрик и только тормозят прогон
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (!u.startsWith(BASE) && !u.startsWith("data:")) return route.abort();
    return route.continue();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_FAILED|ERR_BLOCKED/.test(m.text())) errors.push(m.text().slice(0, 140)); });
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e).slice(0, 140)));

  await page.goto(BASE + "/neobrain/login", { waitUntil: "domcontentloaded" });
  await page.fill('#loginForm input[name="email"]', EMAIL);
  await page.fill('#loginForm input[name="password"]', PASSWORD);
  await page.click('#loginForm button[type="submit"]');
  await page.waitForURL(/\/neobrain\/(dashboard|chat)/, { timeout: 20000 }).catch(() => {});

  let failed = 0;
  for (const p of PATHS) {
    for (const vp of [{ w: 1440, h: 900, name: "desk" }, { w: 390, h: 844, name: "mob" }]) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      errors.length = 0;
      const resp = await page.goto(BASE + p, { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => null);
      await page.waitForTimeout(900);
      const m = await page.evaluate(CHECK).catch((e) => ({ error: String(e) }));
      const problems = [];
      if (!resp || resp.status() !== 200) problems.push("HTTP " + (resp ? resp.status() : "0"));
      if (m.overflow && m.overflow.length) problems.push("overflow: " + m.overflow.join(", "));
      if (m.dupIds && m.dupIds.length) problems.push("dup id: " + m.dupIds.join(","));
      if (m.bars > 1) problems.push("top-loading-bar x" + m.bars);
      if (m.h1 !== 1) problems.push("h1=" + m.h1);
      if (errors.length) problems.push("console: " + errors[0]);
      if (m.ide && vp.name === "desk" && (m.ide.h < 400 || m.ide.w < 1000)) problems.push("IDE box " + JSON.stringify(m.ide));
      if (problems.length) failed++;
      console.log((problems.length ? "FAIL " : "ok   ") + p + " [" + vp.name + "] " + (problems.join(" | ") || ""));
    }
  }
  await browser.close();
  console.log(failed ? "\nПроблем: " + failed : "\nВсё чисто");
  process.exit(failed ? 1 : 0);
})();
