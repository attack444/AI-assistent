// Комплексный SEO-аудит одной страницы: 20+ параметров с оценкой.
// Снимок одной страницы + проверка robots.txt и sitemap.xml по домену.
const { fetchPublic } = require("./ssrf");

// ——— helpers ———
function pick(html, re) {
  return (html.match(re)?.[1] || "").trim().replace(/\s+/g, " ").slice(0, 500);
}
function pickAll(html, re) {
  const out = [];
  const rx = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m;
  while ((m = rx.exec(html)) !== null && out.length < 50) {
    out.push((m[1] || "").trim().replace(/\s+/g, " ").slice(0, 200));
  }
  return out;
}
function stripTags(s) {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
function urlOrigin(u) {
  try { return new URL(u).origin; } catch { return null; }
}

// ——— парсинг HTML ———
function extractSeo(html, baseUrl) {
  // === Мета ===
  const title = pick(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const description = pick(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const charset = pick(html, /<meta[^>]+charset=["']?([a-zA-Z0-9-]+)/i);
  const viewport = pick(html, /<meta[^>]+name=["']viewport["'][^>]+content=["']([^"']*)["']/i);
  const lang = pick(html, /<html[^>]+lang=["']([^"']*)["']/i);
  const canonical = pick(html, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
  const robots = pick(html, /<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)["']/i);
  const favicon = pick(html, /<link[^>]+rel=["'](?:icon|shortcut icon)["'][^>]+href=["']([^"']*)["']/i);

  // === Заголовки ===
  const h1s = pickAll(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i).map(stripTags);
  const h2s = pickAll(html, /<h2[^>]*>([\s\S]*?)<\/h2>/i).map(stripTags);
  const h3s = pickAll(html, /<h3[^>]*>([\s\S]*?)<\/h3>/i).map(stripTags);

  // === Соцсети / Open Graph / Twitter ===
  const ogTitle = pick(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);
  const ogDescription = pick(html, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i);
  const ogImage = pick(html, /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i);
  const ogUrl = pick(html, /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']*)["']/i);
  const ogType = pick(html, /<meta[^>]+property=["']og:type["'][^>]+content=["']([^"']*)["']/i);
  const twitterCard = pick(html, /<meta[^>]+name=["']twitter:card["'][^>]+content=["']([^"']*)["']/i);
  const twitterTitle = pick(html, /<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']*)["']/i);
  const twitterImage = pick(html, /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']*)["']/i);

  // === Контент ===
  const imgs = pickAll(html, /<img\b[^>]*>/gi);
  const imgCount = imgs.length;
  const imgWithAlt = imgs.filter((t) => /alt=["'][^"']+["']/i.test(t)).length;
  const imgWithoutAlt = imgCount - imgWithAlt;
  const links = pickAll(html, /<a\b[^>]*href=["']([^"']+)["']/gi);
  const linkCount = links.length;
  const externalLinks = links.filter((h) => /^https?:\/\//i.test(h) && baseUrl && !h.startsWith(urlOrigin(baseUrl) || "\0")).length;
  const scriptCount = (html.match(/<script\b/gi) || []).length;
  const jsonLdBlocks = pickAll(html, /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  const jsonLdCount = jsonLdBlocks.length;
  const jsonLdTypes = [];
  for (const b of jsonLdBlocks.slice(0, 10)) {
    try {
      const d = JSON.parse(b);
      const arr = Array.isArray(d) ? d : [d];
      for (const x of arr) if (x && x["@type"]) jsonLdTypes.push(String(x["@type"]));
    } catch { /* битый JSON-LD */ }
  }
  // Приблизительный объём текста (без script/style)
  const textOnly = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const wordCount = textOnly.split(" ").filter((w) => w.length > 1).length;

  // === Технические ===
  const https = /^https:/i.test(baseUrl || "");
  const htmlSize = Buffer.byteLength(html, "utf8");

  return {
    meta: { title, description, charset, viewport, lang, canonical, robots, favicon },
    headings: { h1: h1s, h2: h2s, h3: h3s },
    social: { ogTitle, ogDescription, ogImage, ogUrl, ogType, twitterCard, twitterTitle, twitterImage },
    content: {
      imgCount, imgWithAlt, imgWithoutAlt, linkCount, externalLinks,
      scriptCount, jsonLdCount, jsonLdTypes: [...new Set(jsonLdTypes)],
      wordCount, htmlSize,
    },
    technical: { https },
  };
}

// ——— Проверки (issue + группировка + оценка) ———
function evaluate(data, baseUrl) {
  const { meta, headings, social, content, technical } = data;
  const issues = []; // { level: 'ok'|'warn'|'error', group, key, message, hint? }

  function ok(group, key, message) { issues.push({ level: "ok", group, key, message }); }
  function warn(group, key, message, hint) { issues.push({ level: "warn", group, key, message, hint }); }
  function error(group, key, message, hint) { issues.push({ level: "error", group, key, message, hint }); }

  // === Мета ===
  if (!meta.title) error("meta", "title", "Нет <title>", "Заголовок — главный сигнал для поисковика. 50–60 символов.");
  else if (meta.title.length < 30) warn("meta", "title", `Title короткий (${meta.title.length} симв.)`, "Рекомендуется 50–60 символов.");
  else if (meta.title.length > 60) warn("meta", "title", `Title длинный (${meta.title.length} симв.)`, "Поисковик обрежет после 60. Уложите ключ в начало.");
  else ok("meta", "title", `Title ${meta.title.length} симв. — в норме`);

  if (!meta.description) warn("meta", "description", "Нет meta description", "Сниппет в выдаче формируется из него. 140–160 символов.");
  else if (meta.description.length < 80) warn("meta", "description", `Description короткий (${meta.description.length})`, "Рекомендуется 140–160 символов.");
  else if (meta.description.length > 170) warn("meta", "description", `Description длинный (${meta.description.length})`, "Поисковик обрежет после 160.");
  else ok("meta", "description", `Description ${meta.description.length} симв. — в норме`);

  if (!meta.charset) error("meta", "charset", "Нет meta charset", "Символы могут отображаться «кракозябрами». Добавьте <meta charset=\"utf-8\">.");
  else ok("meta", "charset", `Charset: ${meta.charset}`);

  if (!meta.viewport) error("meta", "viewport", "Нет meta viewport", "Страница будет неудобна на телефоне. Добавьте <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.");
  else ok("meta", "viewport", "Viewport настроен (адаптив)");

  if (!meta.lang) warn("meta", "lang", "Нет атрибута lang у <html>", "Помогает поисковикам и скринридерам. Например, lang=\"ru\".");
  else ok("meta", "lang", `Язык: ${meta.lang}`);

  if (!meta.canonical) warn("meta", "canonical", "Нет canonical", "Может привести к дублям в индексе. Добавьте <link rel=\"canonical\">.");
  else ok("meta", "canonical", "Canonical задан");

  if (meta.robots && /noindex/i.test(meta.robots)) error("meta", "robots", "Страница закрыта от индексации (noindex)", "Уберите noindex из meta robots, иначе страница не попадёт в выдачу.");
  else ok("meta", "robots", meta.robots ? `Robots: ${meta.robots}` : "Robots не блокирует индексацию");

  if (!meta.favicon) warn("meta", "favicon", "Нет favicon", "Маленькая иконка в браузере и закладках — влияет на доверие.");
  else ok("meta", "favicon", "Favicon задан");

  // === Заголовки ===
  if (headings.h1.length === 0) error("headings", "h1", "Нет <h1>", "H1 — главный заголовок страницы. Он должен быть один и содержать основной запрос.");
  else if (headings.h1.length > 1) warn("headings", "h1", `Несколько H1 (${headings.h1.length})`, "Один H1 на страницу — лучшая практика. Разделите смыслы через H2.");
  else ok("headings", "h1", `H1: «${headings.h1[0].slice(0, 60)}»`);

  if (headings.h2.length === 0) warn("headings", "h2", "Нет H2", "Структурируйте контент: разделы через H2 улучшают восприятие.");
  else ok("headings", "h2", `H2: ${headings.h2.length} шт.`);

  if (headings.h3.length === 0) warn("headings", "h3", "Нет H3", "Дополнительная иерархия — для длинных страниц.");
  else ok("headings", "h3", `H3: ${headings.h3.length} шт.`);

  // === Соцсети / OG ===
  const ogScore = [social.ogTitle, social.ogDescription, social.ogImage, social.ogUrl].filter(Boolean).length;
  if (ogScore === 0) error("social", "og", "Нет Open Graph", "При репосте в VK/Telegram не будет превью. Добавьте og:title, og:description, og:image, og:url.");
  else if (ogScore < 4) warn("social", "og", `Open Graph неполный (${ogScore}/4)`, "Добавьте недостающие: og:title, og:description, og:image, og:url.");
  else ok("social", "og", "Open Graph полный (4/4)");

  if (!social.twitterCard) warn("social", "twitter", "Нет Twitter Card", "Для красивого превью в Twitter/X. Обычно <meta name=\"twitter:card\" content=\"summary_large_image\">.");
  else ok("social", "twitter", "Twitter Card задан");

  // === Контент ===
  if (content.imgCount === 0) warn("content", "img", "Нет изображений", "Визуал улучшает вовлечение и время на странице.");
  else if (content.imgWithoutAlt > 0) warn("content", "img", `${content.imgWithoutAlt} из ${content.imgCount} img без alt`, "Alt — для доступности и картинок в поиске. Добавьте описания.");
  else ok("content", "img", `Все ${content.imgCount} img с alt`);

  if (content.wordCount < 300) warn("content", "text", `Мало текста (${content.wordCount} слов)`, "Поисковики любят содержательные страницы. Ориентир: 500+ слов для статей.");
  else if (content.wordCount > 800) ok("content", "text", `Текст ${content.wordCount} слов — отлично`);
  else ok("content", "text", `Текст ${content.wordCount} слов — норма`);

  if (content.linkCount < 3) warn("content", "links", `Мало ссылок (${content.linkCount})`, "Внутренние ссылки помогают навигации и распределению веса.");
  else ok("content", "links", `Ссылок: ${content.linkCount}`);

  if (content.jsonLdCount === 0) warn("content", "jsonld", "Нет структурированных данных (JSON-LD)", "Schema.org даёт расширенные сниппеты в выдаче (звёзды, FAQ, хлебные крошки).");
  else ok("content", "jsonld", `JSON-LD: ${content.jsonLdCount} блок(ов) — ${content.jsonLdTypes.slice(0, 3).join(", ")}`);

  // === Технические ===
  if (!technical.https) error("tech", "https", "Сайт по HTTP", "HTTPS обязателен: без него браузеры показывают «Не защищено», а Google понижает.");
  else ok("tech", "https", "HTTPS включён");

  if (content.htmlSize > 500 * 1024) warn("tech", "size", `Тяжёлый HTML (${(content.htmlSize / 1024).toFixed(0)} КБ)`, "Уменьшите инлайн-стили/скрипты, вынесите в файлы.");
  else ok("tech", "size", `HTML ${(content.htmlSize / 1024).toFixed(0)} КБ`);

  // === Оценка ===
  const weights = { error: 0, warn: 0.5, ok: 1 };
  const groups = ["meta", "headings", "social", "content", "tech"];
  const groupStats = {};
  let totalPoints = 0, maxPoints = 0;
  for (const g of groups) {
    const groupIssues = issues.filter((i) => i.group === g);
    const pts = groupIssues.reduce((s, i) => s + weights[i.level], 0);
    const max = groupIssues.length;
    groupStats[g] = {
      points: Math.round(pts * 10) / 10,
      max,
      pct: max ? Math.round((pts / max) * 100) : 100,
      ok: groupIssues.filter((i) => i.level === "ok").length,
      warn: groupIssues.filter((i) => i.level === "warn").length,
      error: groupIssues.filter((i) => i.level === "error").length,
    };
    totalPoints += pts;
    maxPoints += max;
  }
  const score = maxPoints ? Math.round((totalPoints / maxPoints) * 100) : 0;

  return {
    score,
    grade: score >= 90 ? "отлично" : score >= 75 ? "хорошо" : score >= 50 ? "средне" : "плохо",
    categories: groupStats,
    issues,
    counts: {
      ok: issues.filter((i) => i.level === "ok").length,
      warn: issues.filter((i) => i.level === "warn").length,
      error: issues.filter((i) => i.level === "error").length,
    },
  };
}

// ——— robots.txt + sitemap.xml ———
async function checkRobotsAndSitemap(baseUrl) {
  const origin = urlOrigin(baseUrl);
  if (!origin) return { robotsTxt: null, sitemapXml: null };
  const out = { robotsTxt: null, sitemapXml: null };
  try {
    const r = await fetchPublic(origin + "/robots.txt", { timeoutMs: 6000 });
    if (r.ok) {
      const txt = await r.text();
      out.robotsTxt = { ok: true, length: txt.length, disallowAll: /disallow:\s*\/\s*$/im.test(txt) };
    } else out.robotsTxt = { ok: false, status: r.status };
  } catch { out.robotsTxt = { ok: false, error: "недоступен" }; }
  try {
    const s = await fetchPublic(origin + "/sitemap.xml", { timeoutMs: 6000 });
    if (s.ok) {
      const xml = await s.text();
      const urls = (xml.match(/<loc>/gi) || []).length;
      out.sitemapXml = { ok: true, urls };
    } else out.sitemapXml = { ok: false, status: s.status };
  } catch { out.sitemapXml = { ok: false, error: "недоступен" }; }
  return out;
}

// ——— Главная функция ———
async function auditPageUrl(url) {
  const t0 = Date.now();
  try {
    const resp = await fetchPublic(url, { timeoutMs: 15000 });
    const html = await resp.text();
    const data = extractSeo(html, url);
    const evalResult = evaluate(data, url);
    const extras = await checkRobotsAndSitemap(url);

    // robots/sitemap в issue
    if (extras.robotsTxt) {
      if (extras.robotsTxt.disallowAll) evalResult.issues.push({
        level: "error", group: "tech", key: "robots.txt",
        message: "robots.txt закрывает весь сайт от индексации",
        hint: "Уберите Disallow: / из robots.txt, иначе поисковики не смогут обойти сайт.",
      });
      else evalResult.issues.push({ level: "ok", group: "tech", key: "robots.txt", message: "robots.txt доступен" });
    } else {
      evalResult.issues.push({ level: "warn", group: "tech", key: "robots.txt", message: "Нет robots.txt", hint: "Можно без него, но лучше добавить: где карта, где закрытые разделы." });
    }
    if (extras.sitemapXml?.ok) {
      evalResult.issues.push({ level: "ok", group: "tech", key: "sitemap", message: `sitemap.xml: ${extras.sitemapXml.urls} URL` });
    } else {
      evalResult.issues.push({ level: "warn", group: "tech", key: "sitemap", message: "Нет sitemap.xml", hint: "Карта сайта помогает индексации новых страниц." });
    }

    // пересчёт после добавления robots/sitemap
    const groups = ["meta", "headings", "social", "content", "tech"];
    const weights = { error: 0, warn: 0.5, ok: 1 };
    let tp = 0, mp = 0;
    for (const g of groups) {
      const gi = evalResult.issues.filter((i) => i.group === g);
      const pts = gi.reduce((s, i) => s + weights[i.level], 0);
      evalResult.categories[g] = {
        pct: gi.length ? Math.round((pts / gi.length) * 100) : 100,
        ok: gi.filter((i) => i.level === "ok").length,
        warn: gi.filter((i) => i.level === "warn").length,
        error: gi.filter((i) => i.level === "error").length,
      };
      tp += pts; mp += gi.length;
    }
    evalResult.score = mp ? Math.round((tp / mp) * 100) : 0;
    evalResult.grade = evalResult.score >= 90 ? "отлично" : evalResult.score >= 75 ? "хорошо" : evalResult.score >= 50 ? "средне" : "плохо";
    evalResult.counts = {
      ok: evalResult.issues.filter((i) => i.level === "ok").length,
      warn: evalResult.issues.filter((i) => i.level === "warn").length,
      error: evalResult.issues.filter((i) => i.level === "error").length,
    };

    return {
      url, status: resp.status, ms: Date.now() - t0, ok: resp.ok,
      ...data, ...extras, ...evalResult,
    };
  } catch (err) {
    return {
      url, status: 0, ms: Date.now() - t0, ok: false,
      error: err.message,
      issues: [{ level: "error", group: "tech", key: "access", message: "Сайт недоступен", hint: err.message }],
      score: 0, grade: "ошибка",
      counts: { ok: 0, warn: 0, error: 1 },
      categories: {},
    };
  }
}

module.exports = { extractSeo, evaluate, auditPageUrl, checkRobotsAndSitemap };
