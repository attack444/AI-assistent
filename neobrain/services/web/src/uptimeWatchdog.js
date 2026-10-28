// =============================================================================
//  Проверка доступности опубликованных сайтов: раз в 5 минут HEAD/GET,
//  при ошибке — VK-алерт (не чаще раза в 30 минут на сайт).
// =============================================================================
const prisma = require("./db");
const redis = require("./redis");
const { sendAdminAlert } = require("./notify");
const { fetchPublic } = require("./utils/ssrf");

let started = false;

async function checkSites() {
  const sites = await prisma.project.findMany({
    where: { published: true },
    select: { id: true, name: true, domain: true, slug: true },
    take: 200,
  });
  const results = [];
  for (const s of sites) {
    const host = (s.domain || (s.slug ? s.slug + ".neobrain.site" : "")).toLowerCase();
    if (!host) continue;
    let ok = false, status = 0, error = null;
    try {
      const r = await fetchPublic("https://" + host + "/", {
        timeoutMs: 10000,
        redirects: 3,
        headers: { "User-Agent": "NeoBrain-Uptime/1.0" },
      });
      status = r.status;
      ok = status < 500;
      try { if (r.body) await r.body.cancel(); } catch (e) { /* ignore */ }
    } catch (e) {
      error = (e.cause && e.cause.code) || e.code || e.message;
    }
    results.push({ id: s.id, name: s.name, host, ok, status, error });
    if (!ok) {
      const key = "alert:uptime:" + s.id;
      const first = await redis.set(key, "1", "EX", 1800, "NX").catch(() => null);
      if (first === "OK") {
        await sendAdminAlert(
          `🔴 Сайт недоступен: ${s.name} (${host})\nHTTP ${status || "—"} ${error || ""}`.slice(0, 500)
        ).catch(() => {});
      }
    }
  }
  return results;
}

function start() {
  if (started || process.env.NODE_ENV === "test") return;
  started = true;
  setTimeout(() => checkSites().catch((e) => console.error("[uptime]", e.message)), 3 * 60 * 1000);
  setInterval(() => checkSites().catch((e) => console.error("[uptime]", e.message)), 5 * 60 * 1000);
}

module.exports = { checkSites, start };
