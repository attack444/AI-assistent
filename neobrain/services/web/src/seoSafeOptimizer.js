// Безопасные on-page правки в тестовой копии сайта NeoBrain.
// Используется бесплатной кнопкой в кабинете сайта и платным заказом optimization.
const fs = require("fs/promises");
const path = require("path");
const util = require("util");
const { execFile } = require("child_process");
const prisma = require("./db");
const config = require("./config");
const execFileP = util.promisify(execFile);
const stageDirOf = (id) => path.join(config.sitesRoot, id + "-stage");

async function apply(project) {
  const live = path.join(config.sitesRoot, project.id);
  const stage = stageDirOf(project.id);
  await fs.access(live);

  await fs.rm(stage, { recursive: true, force: true });
  await fs.cp(live, stage, { recursive: true });

  const host = project.domain || (project.slug ? project.slug + ".neobrain.site" : null);
  const siteUrl = host ? `https://${host}/` : "";
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const changes = [];

  function patchHtml(html) {
    let out = html;
    if (!/<html[^>]*\blang=/i.test(out)) {
      const before = out;
      out = out.replace(/<html\b/i, '<html lang="ru"');
      if (out !== before) changes.push("lang=ru");
    }
    if (!/<head[^>]*>/i.test(out)) out = out.replace(/<html[^>]*>/i, (m) => m + "\n<head></head>");
    const add = (label, re, snippet) => {
      if (re.test(out)) return;
      const before = out;
      out = out.replace(/<\/head>/i, `  ${snippet}\n</head>`);
      if (out !== before) changes.push(label);
    };
    add("meta charset", /<meta[^>]+charset=/i, '<meta charset="utf-8">');
    add("meta viewport", /<meta[^>]+name=["']viewport["']/i, '<meta name="viewport" content="width=device-width, initial-scale=1">');
    add("title", /<title[^>]*>[\s\S]*?<\/title>/i, `<title>${esc(project.name || "Сайт")}</title>`);
    add("meta description", /<meta[^>]+name=["']description["']/i, `<meta name="description" content="${esc(project.name || "Сайт")} — официальный сайт.">`);
    if (siteUrl) add("canonical", /<link[^>]+rel=["']canonical["']/i, `<link rel="canonical" href="${esc(siteUrl)}">`);
    if (/<img\b(?![^>]*\balt=)/i.test(out)) {
      const before = out;
      out = out.replace(/<img\b(?![^>]*\balt=)/gi, '<img alt=""');
      if (out !== before) changes.push("alt у изображений");
    }
    return out;
  }

  const indexPath = path.join(stage, "index.html");
  const oldHtml = await fs.readFile(indexPath, "utf8");
  const newHtml = patchHtml(oldHtml);
  if (newHtml !== oldHtml) await fs.writeFile(indexPath, newHtml, "utf8");

  const robotsPath = path.join(stage, "robots.txt");
  try { await fs.access(robotsPath); } catch (e) {
    await fs.writeFile(robotsPath, `User-agent: *\nAllow: /\n${siteUrl ? "Sitemap: " + siteUrl + "sitemap.xml\n" : ""}`, "utf8");
    changes.push("robots.txt");
  }
  const sitemapPath = path.join(stage, "sitemap.xml");
  try { await fs.access(sitemapPath); } catch (e) {
    await fs.writeFile(sitemapPath, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${siteUrl ? `<url><loc>${esc(siteUrl)}</loc></url>` : ""}</urlset>\n`, "utf8");
    changes.push("sitemap.xml");
  }

  let diff = "";
  try {
    const tmp = path.join("/tmp", "optimize-" + project.id + "-" + Date.now() + ".html");
    await fs.writeFile(tmp, oldHtml, "utf8");
    const r = await execFileP("diff", ["-u", tmp, indexPath], { timeout: 5000, maxBuffer: 1024 * 1024 }).catch((e) => e);
    diff = String((r && (r.stdout || (r.output && r.output[1]))) || "").slice(0, 12000);
    await fs.unlink(tmp).catch(() => {});
  } catch (e) { /* не критично */ }

  return { changes, diff, url: "/p/" + project.id + "-stage/" };
}

module.exports = { apply };
