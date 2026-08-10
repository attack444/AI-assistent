"""Tests for seo_automation."""
from pathlib import Path

import seo_automation as seo


def test_audit_html_seo_issues():
    html = "<html><head><title>OK</title></head><body><h1>Hi</h1></body></html>"
    r = seo.audit_html_seo(html, "https://example.com/")
    assert "нет meta description" in r["issues"]
    assert any("viewport" in i for i in r["issues"])


def test_generate_robots_and_sitemap(tmp_path: Path):
    root = tmp_path / "site"
    root.mkdir()
    (root / "index.html").write_text("<html><head><title>x</title></head><body></body></html>", encoding="utf-8")
    (root / "about.html").write_text("<html><head><title>a</title></head><body></body></html>", encoding="utf-8")
    out = seo.write_seo_files(root, "https://example.com")
    assert out["ok"] is True
    assert (root / "robots.txt").is_file()
    assert (root / "sitemap.xml").is_file()
    assert "https://example.com/" in (root / "sitemap.xml").read_text(encoding="utf-8")
