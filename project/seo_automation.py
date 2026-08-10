"""SEO automation — robots.txt, sitemap.xml, batch audit for client sites."""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urljoin, urlparse

_MAX_URLS = 500
_HTML_EXT = frozenset({".html", ".htm", ""})


def _is_html_path(path: Path) -> bool:
    if path.name.startswith("."):
        return False
    if path.suffix.lower() in {".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".woff", ".woff2", ".map", ".json", ".xml", ".txt"}:
        return path.suffix.lower() in {".html", ".htm", ""}
    return path.suffix.lower() in _HTML_EXT or path.name.lower() in {"index", "index.html"}


def discover_urls(site_root: Path, base_url: str, *, max_urls: int = _MAX_URLS) -> List[str]:
    """Collect public HTML URLs under site root for sitemap."""
    root = site_root.resolve()
    base = base_url.rstrip("/") + "/"
    urls: List[str] = []
    if not root.is_dir():
        return urls
    for p in sorted(root.rglob("*")):
        if not p.is_file() or not _is_html_path(p):
            continue
        rel = p.relative_to(root).as_posix()
        if rel in ("index.html", "index.htm"):
            urls.append(base)
        else:
            urls.append(urljoin(base, rel))
        if len(urls) >= max_urls:
            break
    if not urls and (root / "index.html").is_file():
        urls.append(base)
    return sorted(set(urls))


def generate_robots_txt(base_url: str, *, allow_all: bool = True, sitemap_url: Optional[str] = None) -> str:
    lines = ["User-agent: *"]
    lines.append("Allow: /" if allow_all else "Disallow: /")
    sm = sitemap_url or urljoin(base_url.rstrip("/") + "/", "sitemap.xml")
    lines.append(f"Sitemap: {sm}")
    return "\n".join(lines) + "\n"


def generate_sitemap_xml(urls: List[str], *, changefreq: str = "weekly", priority: str = "0.8") -> str:
    urlset = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    for loc in urls[:_MAX_URLS]:
        u = ET.SubElement(urlset, "url")
        ET.SubElement(u, "loc").text = loc
        ET.SubElement(u, "changefreq").text = changefreq
        ET.SubElement(u, "priority").text = priority
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(urlset, encoding="unicode")


def audit_html_seo(html: str, url: str = "") -> Dict[str, Any]:
    """Lightweight on-page SEO check (no network)."""
    issues: List[str] = []
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", html, re.I)
    title = (title_m.group(1).strip() if title_m else "")[:300]
    desc_m = re.search(
        r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)["\']',
        html,
        re.I,
    )
    description = (desc_m.group(1).strip() if desc_m else "")[:300]
    h1_m = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", html, re.I)
    h1 = re.sub(r"<[^>]+>", "", h1_m.group(1)).strip()[:200] if h1_m else ""
    canon_m = re.search(r'<link[^>]+rel=["\']canonical["\'][^>]+href=["\']([^"\']*)["\']', html, re.I)
    canonical = (canon_m.group(1).strip() if canon_m else "")

    if not title:
        issues.append("нет <title>")
    elif len(title) > 60:
        issues.append(f"title длинный ({len(title)} симв.)")
    if not description:
        issues.append("нет meta description")
    elif len(description) > 160:
        issues.append(f"description длинный ({len(description)} симв.)")
    if not h1:
        issues.append("нет <h1>")
    if not re.search(r'<meta[^>]+charset=', html, re.I):
        issues.append("нет meta charset")
    if not re.search(r'<meta[^>]+name=["\']viewport["\']', html, re.I):
        issues.append("нет viewport (мобильная вёрстка)")
    if url and canonical and urlparse(canonical).path != urlparse(url).path:
        issues.append(f"canonical указывает на другой URL: {canonical}")

    return {
        "url": url,
        "title": title,
        "description": description,
        "h1": h1,
        "canonical": canonical,
        "issues": issues,
        "ok": len(issues) == 0,
    }


def write_seo_files(site_root: Path, base_url: str) -> Dict[str, Any]:
    """Generate robots.txt + sitemap.xml into site root."""
    root = site_root.resolve()
    if not root.is_dir():
        return {"ok": False, "error": f"Не директория: {root}"}
    urls = discover_urls(root, base_url)
    robots = generate_robots_txt(base_url)
    sitemap = generate_sitemap_xml(urls)
    (root / "robots.txt").write_text(robots, encoding="utf-8")
    (root / "sitemap.xml").write_text(sitemap, encoding="utf-8")
    return {"ok": True, "urls": len(urls), "files": ["robots.txt", "sitemap.xml"]}


def audit_site_directory(site_root: Path, base_url: str) -> Dict[str, Any]:
    """Audit all indexable HTML files in a deployed static site."""
    root = site_root.resolve()
    results: List[Dict[str, Any]] = []
    for p in sorted(root.rglob("*.html"))[:50]:
        if p.name.startswith("."):
            continue
        rel = p.relative_to(root).as_posix()
        url = base_url.rstrip("/") + "/" if rel == "index.html" else urljoin(base_url.rstrip("/") + "/", rel)
        try:
            html = p.read_text(encoding="utf-8", errors="ignore")
            results.append(audit_html_seo(html, url))
        except OSError as exc:
            results.append({"url": url, "ok": False, "issues": [str(exc)]})
    summary = {
        "total": len(results),
        "with_issues": sum(1 for r in results if r.get("issues")),
    }
    return {"ok": True, "summary": summary, "results": results}
