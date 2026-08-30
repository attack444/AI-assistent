// Быстрый SEO-снимок одной страницы (логика совпадает с worker seo-audit).
const { fetchPublic } = require("./ssrf");

function extractSeo(html) {
  const pick = (re) => (html.match(re)?.[1] || "").trim().slice(0, 300);
  const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const description = pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const h1 = pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const canonical = pick(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
  const ogTitle = pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);
  const ogImage = pick(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i);
  const issues = [];
  if (!title) issues.push("нет <title>");
  else if (title.length > 60) issues.push("title длиннее 60 символов");
  if (!description) issues.push("нет meta description");
  else if (description.length > 160) issues.push("description длиннее 160 символов");
  if (!h1) issues.push("нет <h1>");
  if (!/<meta[^>]+charset=/i.test(html)) issues.push("нет meta charset");
  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) issues.push("нет viewport");
  if (!canonical) issues.push("нет canonical (рекомендуется)");
  if (!ogTitle) issues.push("нет og:title");
  return { title, description, h1, canonical, ogTitle, ogImage, issues };
}

async function auditPageUrl(url) {
  const t0 = Date.now();
  try {
    // SSRF-защита: только публичные http(s) URL, редиректы проверяются каждый
    const resp = await fetchPublic(url, { timeoutMs: 15000 });
    const html = await resp.text();
    const seo = extractSeo(html);
    return { url, status: resp.status, ms: Date.now() - t0, ...seo, ok: resp.ok };
  } catch (err) {
    return {
      url,
      status: 0,
      ms: Date.now() - t0,
      ok: false,
      error: err.message,
      issues: ["страница недоступна"],
    };
  }
}

module.exports = { extractSeo, auditPageUrl };
