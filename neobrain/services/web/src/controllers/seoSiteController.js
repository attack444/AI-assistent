// =============================================================================
//  SEO-сайты клиентов: добавление, верификация владения, baseline-аудит.
//  Внешние сайты и сайты NeoBrain. Аналитика/история — после верификации.
// =============================================================================
const crypto = require("crypto");
const dns = require("dns").promises;
const prisma = require("../db");
const { assertPublicUrl, fetchPublic } = require("../utils/ssrf");
const { auditPageUrl } = require("../utils/seoPageAudit");
const mailer = require("../mailer");
const llm = require("../llm");

function normalizeUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) throw new Error("Укажите адрес сайта");
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  const u = new URL(s);
  if (!u.hostname || u.hostname.includes(" ")) throw new Error("Некорректный адрес");
  return u.origin + "/";
}

function ownerWhere(req, id) {
  return { id, ownerId: req.user.id };
}

async function addSite(req, res) {
  try {
    const url = normalizeUrl(req.body && req.body.url);
    await assertPublicUrl(url);
    const u = new URL(url);
    const domain = u.hostname.toLowerCase().replace(/^www\./, "");
    if (domain.length > 253) throw new Error("Слишком длинный домен");

    const count = await prisma.seoSite.count({ where: { ownerId: req.user.id } }).catch(() => 0);
    if (count >= 20) return res.status(400).json({ error: "Максимум 20 сайтов на аккаунт" });

    const exists = await prisma.seoSite.findFirst({ where: { ownerId: req.user.id, domain } });
    if (exists) return res.status(409).json({ error: "Этот сайт уже добавлен", site: exists });

    // Сайт на NeoBrain: поддомен <slug>.neobrain.site — верифицируем автоматически.
    let projectId = null;
    let verifiedAt = null;
    if (domain.endsWith(".neobrain.site")) {
      const slug = domain.slice(0, -".neobrain.site".length);
      const project = await prisma.project.findFirst({ where: { slug, ownerId: req.user.id }, select: { id: true } }).catch(() => null);
      if (project) { projectId = project.id; verifiedAt = new Date(); }
    }

    const site = await prisma.seoSite.create({
      data: {
        ownerId: req.user.id,
        url,
        domain,
        name: String((req.body && req.body.name) || domain).slice(0, 120),
        verificationToken: "nb-" + crypto.randomBytes(16).toString("hex"),
        status: verifiedAt ? "verified" : "pending",
        verifiedAt,
        projectId,
      },
    });
    res.status(201).json({ ok: true, site });
  } catch (e) {
    res.status(400).json({ error: e.message || "Не удалось добавить сайт" });
  }
}

async function listSites(req, res) {
  const sites = await prisma.seoSite.findMany({
    where: { ownerId: req.user.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, url: true, domain: true, name: true, status: true, verifiedAt: true,
      createdAt: true, lastAuditAt: true, projectId: true, lastAuditJson: true,
    },
  });
  res.json({
    ok: true,
    sites: sites.map((s) => {
      let audit = null;
      try { audit = s.lastAuditJson ? JSON.parse(s.lastAuditJson) : null; } catch (e) {}
      return {
        ...s,
        audit: audit ? { score: audit.score, grade: audit.grade, counts: audit.counts, ok: audit.ok } : null,
      };
    }),
  });
}

async function getSite(req, res) {
  const site = await prisma.seoSite.findFirst({ where: ownerWhere(req, req.params.id) });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  let audit = null;
  try { audit = site.lastAuditJson ? JSON.parse(site.lastAuditJson) : null; } catch (e) {}
  res.json({ ok: true, site: { ...site, lastAuditJson: undefined, audit } });
}

function metaHasToken(html, token) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']neobrain-verify["'][^>]+content=["']${token}["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']${token}["'][^>]+(?:name|property)=["']neobrain-verify["']`, "i");
  return re.test(html) || re2.test(html);
}

async function verifySite(req, res) {
  const site = await prisma.seoSite.findFirst({ where: ownerWhere(req, req.params.id) });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  if (site.status === "verified") return res.json({ ok: true, verified: true, site });

  const method = String((req.body && req.body.method) || site.verificationMethod || "dns");
  let ok = false;
  let detail = "";

  try {
    if (method === "dns") {
      for (const host of ["_neobrain." + site.domain, site.domain]) {
        try {
          const rows = await dns.resolveTxt(host);
          const flat = rows.map((r) => r.join("")).join("\\n");
          if (flat.includes(site.verificationToken)) { ok = true; detail = "TXT найден: " + host; break; }
        } catch (e) { /* пробуем следующий хост */ }
      }
      if (!ok) detail = "TXT-запись не найдена. Добавьте _neobrain." + site.domain + " → " + site.verificationToken;
    } else if (method === "meta") {
      await assertPublicUrl(site.url);
      const r = await fetchPublic(site.url, { timeoutMs: 15000, redirects: 3 });
      const html = await r.text();
      ok = metaHasToken(html, site.verificationToken);
      detail = ok ? "meta-тег найден" : "meta-тег не найден в <head> главной";
    } else if (method === "file") {
      const fileUrl = new URL("/neobrain-verify.txt", site.url).toString();
      await assertPublicUrl(fileUrl);
      const r = await fetchPublic(fileUrl, { timeoutMs: 12000, redirects: 3 });
      const text = (await r.text()).trim();
      ok = text === site.verificationToken;
      detail = ok ? "файл найден" : "файл /neobrain-verify.txt не совпадает";
    }
  } catch (e) {
    detail = "Ошибка проверки: " + e.message.slice(0, 160);
  }

  if (!ok) {
    await prisma.seoSite.update({ where: { id: site.id }, data: { verificationMethod: method, status: "error" } }).catch(() => {});
    return res.status(400).json({ ok: false, verified: false, error: detail });
  }

  const updated = await prisma.seoSite.update({
    where: { id: site.id },
    data: { status: "verified", verifiedAt: new Date(), verificationMethod: method },
  });
  res.json({ ok: true, verified: true, site: updated });
}

async function auditSite(req, res) {
  const site = await prisma.seoSite.findFirst({ where: ownerWhere(req, req.params.id) });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  if (site.status !== "verified") return res.status(400).json({ error: "Сначала подтвердите владение сайтом" });

  try {
    const audit = await auditPageUrl(site.url);
    await prisma.seoSite.update({
      where: { id: site.id },
      data: { lastAuditAt: new Date(), lastAuditJson: JSON.stringify(audit) },
    });
    await prisma.seoSiteAudit.create({
      data: {
        siteId: site.id,
        score: Number(audit.score || 0),
        grade: audit.grade || null,
        countsJson: JSON.stringify(audit.counts || {}),
        issuesJson: JSON.stringify((audit.issues || []).slice(0, 40)),
      },
    }).catch(() => {});
    // Отчёт на email — копия для клиента, как только данные собраны.
    const owner = await prisma.user.findUnique({ where: { id: site.ownerId }, select: { email: true } }).catch(() => null);
    if (owner && owner.email) {
      const top = (audit.issues || []).filter((i) => i.level === "error").slice(0, 5);
      const escape = (x) => String(x || "").replace(/[<>&]/g, "");
      const html = `<h2>SEO-аудит: ${escape(site.domain)}</h2>` +
        `<p>Оценка: <b>${audit.score}/100</b> (${escape(audit.grade)})</p>` +
        `<p>Ошибок: ${audit.counts ? audit.counts.error : 0}, предупреждений: ${audit.counts ? audit.counts.warn : 0}</p>` +
        (top.length ? "<ul>" + top.map((i) => `<li>${escape(i.message)}</li>`).join("") + "</ul>" : "") +
        `<p><a href="https://neobrain.site/neobrain/seo/site/${site.id}">Открыть отчёт</a></p>`;
      mailer.sendMail({ to: owner.email, subject: `SEO-аудит ${site.domain}: ${audit.score}/100`, html }).catch(() => {});
    }
    res.json({ ok: true, audit });
  } catch (e) {
    res.status(502).json({ error: "Аудит не удался: " + e.message.slice(0, 160) });
  }
}

async function deleteSite(req, res) {
  const site = await prisma.seoSite.findFirst({ where: ownerWhere(req, req.params.id) });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  await prisma.seoSite.delete({ where: { id: site.id } });
  res.json({ ok: true });
}

async function generateContent(req, res) {
  const site = await prisma.seoSite.findFirst({ where: ownerWhere(req, req.params.id) });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  if (site.status !== "verified") return res.status(400).json({ error: "Сначала подтвердите владение сайтом" });

  const topic = String(req.body && req.body.topic || "").trim().slice(0, 300);
  const keywords = String(req.body && req.body.keywords || "").trim().slice(0, 500);
  const tone = String(req.body && req.body.tone || "деловой").slice(0, 40);
  const words = Math.max(500, Math.min(Number(req.body && req.body.words) || 900, 2000));
  if (topic.length < 3) return res.status(400).json({ error: "Опишите тему статьи" });

  const user = await prisma.user.findUnique({ where: { id: site.ownerId }, select: { balanceRub: true } }).catch(() => null);
  if (!user || Number(user.balanceRub || 0) <= 0) {
    return res.status(402).json({ error: "Недостаточно баланса: пополните счёт" });
  }

  const system = [
    "Ты — SEO-редактор. Напиши статью для сайта " + site.url + ".",
    "Верни СТРОГО JSON без markdown:",
    '{"title":"до 60 символов","metaDescription":"140–160 символов","h1":"заголовок статьи","slug":"latin-slug","html":"готовый HTML статьи с h2/h3, списками и CTA","text":"краткое описание для клиента"}',
    "Требования: русский язык, тон " + tone + ", объём около " + words + " слов, без воды и переспама.",
    "Не выдумывай цены, адреса и факты. Если данных нет — используй нейтральные формулировки.",
    "Ключевые слова: " + (keywords || "подбери сам по теме") + ".",
  ].join("\n");

  try {
    const r = await llm.complete({
      taskType: "seo-content",
      temperature: 0.6,
      userId: site.ownerId,
      projectId: site.projectId || undefined,
      messages: [
        { role: "system", content: system },
        { role: "user", content: "Тема: " + topic + "\nСайт: " + site.url },
      ],
    });
    const raw = String(r.text || "");
    const m = raw.match(/\{[\s\S]*\}/);
    let parsed = null;
    if (m) { try { parsed = JSON.parse(m[0]); } catch (e) { /* fallback */ } }
    if (!parsed || !parsed.html) parsed = { title: topic.slice(0, 60), metaDescription: "", h1: topic, slug: "seo-article", html: "<p>" + raw.replace(/</g, "&lt;").slice(0, 20000) + "</p>", text: "Черновик" };

    const content = {
      title: String(parsed.title || topic).slice(0, 80),
      metaDescription: String(parsed.metaDescription || "").slice(0, 200),
      h1: String(parsed.h1 || topic).slice(0, 160),
      slug: String(parsed.slug || "seo-article").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "seo-article",
      html: String(parsed.html || "").slice(0, 60000),
      text: String(parsed.text || "").slice(0, 2000),
      topic,
      words,
      costRub: Number(r.costRub || 0),
      model: r.model || null,
      generatedAt: new Date().toISOString(),
    };
    await prisma.seoSite.update({
      where: { id: site.id },
      data: { lastContentAt: new Date(), lastContentJson: JSON.stringify(content) },
    });
    res.json({ ok: true, content });
  } catch (e) {
    res.status(502).json({ error: "Не удалось сгенерировать контент: " + e.message.slice(0, 160) });
  }
}

async function latestContent(req, res) {
  const site = await prisma.seoSite.findFirst({ where: ownerWhere(req, req.params.id) });
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  let content = null;
  try { content = site.lastContentJson ? JSON.parse(site.lastContentJson) : null; } catch (e) {}
  res.json({ ok: true, content });
}

// Ядро генерации: используется и прямым endpoint, и оплаченным заказом.
async function generateContentForSite(site, opts) {
  const topic = String(opts.topic || "").trim().slice(0, 300);
  const keywords = String(opts.keywords || "").trim().slice(0, 500);
  const tone = String(opts.tone || "деловой").slice(0, 40);
  const words = Math.max(500, Math.min(Number(opts.words) || 900, 2000));
  if (topic.length < 3) throw new Error("Опишите тему статьи");

  const system = [
    "Ты — SEO-редактор. Напиши статью для сайта " + site.url + ".",
    "Верни СТРОГО JSON без markdown:",
    '{"title":"до 60 символов","metaDescription":"140–160 символов","h1":"заголовок статьи","slug":"latin-slug","html":"готовый HTML статьи с h2/h3, списками и CTA","text":"краткое описание для клиента"}',
    "Требования: русский язык, тон " + tone + ", объём около " + words + " слов, без воды и переспама.",
    "Не выдумывай цены, адреса и факты. Если данных нет — используй нейтральные формулировки.",
    "Ключевые слова: " + (keywords || "подбери сам по теме") + ".",
  ].join("\n");

  const r = await llm.complete({
    taskType: "seo-content",
    temperature: 0.6,
    userId: site.ownerId,
    projectId: site.projectId || undefined,
    messages: [
      { role: "system", content: system },
      { role: "user", content: "Тема: " + topic + "\nСайт: " + site.url },
    ],
  });
  const raw = String(r.text || "");
  const m = raw.match(/\{[\s\S]*\}/);
  let parsed = null;
  if (m) { try { parsed = JSON.parse(m[0]); } catch (e) { /* fallback */ } }
  if (!parsed || !parsed.html) parsed = { title: topic.slice(0, 60), metaDescription: "", h1: topic, slug: "seo-article", html: "<p>" + raw.replace(/</g, "&lt;").slice(0, 20000) + "</p>", text: "Черновик" };
  const content = {
    title: String(parsed.title || topic).slice(0, 80),
    metaDescription: String(parsed.metaDescription || "").slice(0, 200),
    h1: String(parsed.h1 || topic).slice(0, 160),
    slug: String(parsed.slug || "seo-article").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "seo-article",
    html: String(parsed.html || "").slice(0, 60000),
    text: String(parsed.text || "").slice(0, 2000),
    topic, words, costRub: Number(r.costRub || 0), model: r.model || null,
    generatedAt: new Date().toISOString(),
  };
  await prisma.seoSite.update({
    where: { id: site.id },
    data: { lastContentAt: new Date(), lastContentJson: JSON.stringify(content) },
  });
  return content;
}

module.exports = { addSite, listSites, getSite, verifySite, auditSite, deleteSite, normalizeUrl, generateContent, latestContent, generateContentForSite };
