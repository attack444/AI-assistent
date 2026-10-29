// OAuth-подключения и синхронизация данных SEO-сайта.
const prisma = require("../db");
const oauth = require("../seoOAuth");

async function ownSite(req) {
  return prisma.seoSite.findFirst({ where: { id: req.params.id, ownerId: req.user.id } });
}

async function status(req, res) {
  const site = await ownSite(req);
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  const conns = await prisma.seoSiteConnection.findMany({
    where: { siteId: site.id },
    select: { provider: true, expiresAt: true, scope: true, updatedAt: true },
  });
  res.json({
    ok: true,
    providers: {
      google: { configured: oauth.configured("google"), connected: conns.some((c) => c.provider === "google") },
      yandex: { configured: oauth.configured("yandex"), connected: conns.some((c) => c.provider === "yandex") },
    },
    connections: conns,
  });
}

async function start(req, res) {
  const site = await ownSite(req);
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  if (site.status !== "verified") return res.status(400).json({ error: "Сначала подтвердите сайт" });
  try {
    const url = await oauth.start(req.params.provider, site.id, req.user.id);
    res.json({ ok: true, url });
  } catch (e) {
    res.status(503).json({ error: e.message });
  }
}

async function callback(req, res) {
  const provider = req.params.provider;
  const sitePage = (siteId, q) => res.redirect("/neobrain/seo/site/" + siteId + (q ? "?" + q : ""));
  try {
    const state = await oauth.consumeState(String(req.query.state || ""));
    if (!state || state.provider !== provider) return res.status(400).send("OAuth state недействителен. Начните подключение заново.");
    const code = String(req.query.code || "");
    if (!code) return res.status(400).send("OAuth: нет code");
    const token = await oauth.exchange(provider, code);
    await oauth.save(state.siteId, provider, token);
    return sitePage(state.siteId, "connected=" + provider);
  } catch (e) {
    const state = String(req.query.state || "");
    return res.status(400).send("Не удалось подключить " + provider + ": " + e.message.slice(0, 200) + ". Вернитесь в кабинет и попробуйте снова. state=" + state.slice(0, 6));
  }
}

async function sync(req, res) {
  const site = await ownSite(req);
  if (!site) return res.status(404).json({ error: "Сайт не найден" });
  const provider = req.params.provider;
  try {
    const data = provider === "google" ? await oauth.syncGoogle(site) : provider === "yandex" ? await oauth.syncYandex(site) : null;
    if (!data) return res.status(400).json({ error: "Неизвестный провайдер" });
    res.json({ ok: true, data });
  } catch (e) {
    res.status(502).json({ error: e.message.slice(0, 220) });
  }
}

module.exports = { status, start, callback, sync };
