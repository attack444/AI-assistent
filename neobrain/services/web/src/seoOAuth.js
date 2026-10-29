// OAuth-подключения SEO-сайтов: Google Search Console + Яндекс.Вебмастер.
// Токены шифруются (tokenCrypto), state — одноразовый в Redis.
const crypto = require("crypto");
const redis = require("./redis");
const prisma = require("./db");
const { encrypt, decrypt } = require("./utils/tokenCrypto");

const BASE = process.env.OAUTH_BASE_URL || "https://neobrain.site";
const REDIRECT = (provider) => BASE + "/api/integrations/" + provider + "/callback";

function cfg(provider) {
  if (provider === "google") {
    return {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      scope: "https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly",
    };
  }
  if (provider === "yandex") {
    return {
      clientId: process.env.YANDEX_WEBMASTER_CLIENT_ID,
      clientSecret: process.env.YANDEX_WEBMASTER_CLIENT_SECRET,
      authUrl: "https://oauth.yandex.ru/authorize",
      tokenUrl: "https://oauth.yandex.ru/token",
      scope: "webmaster:hostinfo",
    };
  }
  return null;
}

function configured(provider) {
  const c = cfg(provider);
  return !!(c && c.clientId && c.clientSecret);
}

async function start(provider, siteId, userId) {
  const c = cfg(provider);
  if (!configured(provider)) throw new Error("OAuth " + provider + " не настроен: нужны Client ID/Secret");
  const state = crypto.randomBytes(24).toString("hex");
  await redis.set("seo:oauth:state:" + state, JSON.stringify({ provider, siteId, userId, at: Date.now() }), "EX", 600);
  const params = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: REDIRECT(provider),
    response_type: "code",
    scope: c.scope,
    state,
  });
  if (provider === "google") {
    params.set("access_type", "offline");
    params.set("prompt", "consent");
    params.set("include_granted_scopes", "true");
  }
  return c.authUrl + "?" + params.toString();
}

async function exchange(provider, code) {
  const c = cfg(provider);
  const body = new URLSearchParams({
    code,
    client_id: c.clientId,
    client_secret: c.clientSecret,
    redirect_uri: REDIRECT(provider),
    grant_type: "authorization_code",
  });
  const r = await fetch(c.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error((d.error_description || d.error || "OAuth token error").slice(0, 160));
  return d;
}

async function save(siteId, provider, token) {
  const expiresAt = token.expires_in ? new Date(Date.now() + Number(token.expires_in) * 1000) : null;
  await prisma.seoSiteConnection.upsert({
    where: { siteId_provider: { siteId, provider } },
    create: {
      siteId, provider,
      accessToken: encrypt(token.access_token),
      refreshToken: token.refresh_token ? encrypt(token.refresh_token) : null,
      expiresAt, scope: token.scope || null,
    },
    update: {
      accessToken: encrypt(token.access_token),
      refreshToken: token.refresh_token ? encrypt(token.refresh_token) : undefined,
      expiresAt, scope: token.scope || null,
    },
  });
}

async function getAccessToken(siteId, provider) {
  const row = await prisma.seoSiteConnection.findUnique({ where: { siteId_provider: { siteId, provider } } });
  if (!row) return null;
  let access = decrypt(row.accessToken);
  if (provider === "google" && row.expiresAt && row.expiresAt.getTime() < Date.now() + 60_000 && row.refreshToken) {
    const c = cfg(provider);
    const body = new URLSearchParams({
      client_id: c.clientId, client_secret: c.clientSecret,
      refresh_token: decrypt(row.refreshToken), grant_type: "refresh_token",
    });
    const r = await fetch(c.tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.access_token) {
      access = d.access_token;
      await prisma.seoSiteConnection.update({
        where: { id: row.id },
        data: { accessToken: encrypt(access), expiresAt: new Date(Date.now() + Number(d.expires_in || 3600) * 1000) },
      });
    }
  }
  return access;
}

async function syncGoogle(site) {
  const token = await getAccessToken(site.id, "google");
  if (!token) throw new Error("Сначала подключите Google Search Console");
  const headers = { Authorization: "Bearer " + token };
  const list = await fetch("https://www.googleapis.com/webmasters/v3/sites", { headers, signal: AbortSignal.timeout(20000) });
  const ld = await list.json().catch(() => ({}));
  if (!list.ok) throw new Error((ld.error && ld.error.message || "GSC sites error").slice(0, 160));
  const sites = (ld.siteEntry || []).map((x) => x.siteUrl);
  const want = site.domain;
  const property = sites.find((u) => u === "sc-domain:" + want) || sites.find((u) => u.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "") === want);
  if (!property) throw new Error("Сайт не найден в GSC. Добавьте его в Search Console: " + want);

  const end = new Date();
  const start = new Date(Date.now() - 28 * 86400000);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const q = await fetch("https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(property) + "/searchAnalytics/query", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ startDate: fmt(start), endDate: fmt(end), dimensions: ["query"], rowLimit: 25 }),
    signal: AbortSignal.timeout(25000),
  });
  const qd = await q.json().catch(() => ({}));
  if (!q.ok) throw new Error((qd.error && qd.error.message || "GSC query error").slice(0, 160));
  const rows = (qd.rows || []).map((r) => ({
    query: r.keys && r.keys[0],
    clicks: r.clicks || 0,
    impressions: r.impressions || 0,
    ctr: r.ctr || 0,
    position: r.position || 0,
  }));
  const data = { property, rows, period: { start: fmt(start), end: fmt(end) }, syncedAt: new Date().toISOString() };
  await prisma.seoSite.update({ where: { id: site.id }, data: { gscJson: JSON.stringify(data), gscSyncedAt: new Date() } });
  return data;
}

async function syncYandex(site) {
  const token = await getAccessToken(site.id, "yandex");
  if (!token) throw new Error("Сначала подключите Яндекс.Вебмастер");
  const headers = { Authorization: "OAuth " + token };
  const ur = await fetch("https://api.webmaster.yandex.net/v4/user/", { headers, signal: AbortSignal.timeout(20000) });
  const ud = await ur.json().catch(() => ({}));
  if (!ur.ok) throw new Error((ud.error_message || "Webmaster user error").slice(0, 160));
  const userId = ud.user_id;
  const hr = await fetch("https://api.webmaster.yandex.net/v4/user/" + userId + "/hosts/", { headers, signal: AbortSignal.timeout(20000) });
  const hd = await hr.json().catch(() => ({}));
  if (!hr.ok) throw new Error((hd.error_message || "Webmaster hosts error").slice(0, 160));
  const hosts = (hd.hosts || []).map((h) => ({ hostId: h.host_id, url: h.ascii_host_url, verified: h.verified }));
  const data = { userId, hosts, syncedAt: new Date().toISOString() };
  await prisma.seoSite.update({ where: { id: site.id }, data: { yandexJson: JSON.stringify(data), yandexSyncedAt: new Date() } });
  return data;
}

async function consumeState(state) {
  const key = "seo:oauth:state:" + state;
  const raw = await redis.get(key);
  if (!raw) return null;
  await redis.del(key);
  try { return JSON.parse(raw); } catch (e) { return null; }
}

module.exports = { configured, start, exchange, save, getAccessToken, syncGoogle, syncYandex, consumeState, REDIRECT };
