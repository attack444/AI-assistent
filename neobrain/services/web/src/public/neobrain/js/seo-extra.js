// Реальные SEO-инструменты: редиректы, sitemap.xml, robots.txt.
(function () {
  var redirectBtn = document.getElementById("redirectCheckBtn");
  var redirectOut = document.getElementById("redirectResult");
  if (redirectBtn) redirectBtn.addEventListener("click", async function () {
    var url = document.getElementById("redirectUrl").value.trim();
    if (!url) { redirectOut.textContent = "Укажите URL"; return; }
    redirectBtn.disabled = true; redirectOut.textContent = "Проверяю…";
    try {
      var res = await nbFetch("/api/seo/redirects", { method: "POST", body: JSON.stringify({ url: url }) });
      var d = await res.json();
      if (!res.ok) throw new Error(d.error || "Ошибка проверки");
      if (!d.chain || !d.chain.length) { redirectOut.textContent = "Нет ответа"; return; }
      redirectOut.innerHTML = d.chain.map(function (x, i) {
        var arrow = i ? "→ " : "";
        return arrow + "<b>" + x.status + "</b> " + escapeHtml(x.url) + (x.location ? "<br><span style='color:var(--muted)'>→ " + escapeHtml(x.location) + "</span>" : "");
      }).join("<br>");
    } catch (e) { redirectOut.textContent = "✗ " + (e.message || "Ошибка"); }
    finally { redirectBtn.disabled = false; }
  });

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  var sitemapBtn = document.getElementById("sitemapBtn");
  if (sitemapBtn) sitemapBtn.addEventListener("click", function () {
    var urls = (document.getElementById("sitemapUrls").value || "").split(/\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!urls.length) return alert("Вставьте хотя бы один URL");
    var xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map(function (u) { return "  <url><loc>" + esc(u) + "</loc></url>"; }).join("\n") +
      "\n</urlset>\n";
    download("sitemap.xml", xml, "application/xml;charset=utf-8");
  });

  var robotsBtn = document.getElementById("robotsBtn");
  if (robotsBtn) robotsBtn.addEventListener("click", function () {
    var sitemap = document.getElementById("robotsSitemap").value.trim();
    var disallow = document.getElementById("robotsDisallow").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var txt = "User-agent: *\nAllow: /\n" + disallow.map(function (p) { return "Disallow: " + p; }).join("\n") +
      (sitemap ? "\n\nSitemap: " + sitemap : "") + "\n";
    download("robots.txt", txt);
  });
})();
