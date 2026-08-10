"""Tests for NeoBrain Learn catalog and assignment checks."""
from __future__ import annotations

import unittest
from unittest import mock

import learn_catalog as lc
import learn_checks as lchk


class LearnCatalogTests(unittest.TestCase):
    def setUp(self):
        # Force fallback path regardless of whether a real NeoBrain server
        # happens to be reachable in this environment (avoids flaky/hermetic
        # test failures when a dev server is running on the default port).
        patcher = mock.patch.object(lc, "_fetch_json", return_value=None)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_fallback_list_courses(self):
        data = lc.list_courses()
        self.assertTrue(data.get("ok"))
        courses = data.get("courses") or []
        self.assertTrue(any(c.get("slug") == "web-basics" for c in courses))

    def test_fallback_get_lesson(self):
        data = lc.get_lesson("web-basics", "html-intro")
        self.assertTrue(data.get("ok"))
        lesson = data["lesson"]
        self.assertEqual(lesson["slug"], "html-intro")
        self.assertTrue(lesson.get("starterFiles"))
        self.assertTrue(lesson.get("checks"))


class LearnChecksTests(unittest.TestCase):
    def test_file_contains_pass(self):
        checks = [{"type": "file_contains", "path": "index.html", "value": "<h1>"}]
        files = {"index.html": "<html><body><h1>Hi</h1></body></html>"}
        result = lchk.run_checks(checks, files)
        self.assertTrue(result["passed"])

    def test_file_contains_fail(self):
        checks = [{"type": "file_contains", "path": "index.html", "value": "<h1>"}]
        files = {"index.html": "<html><body></body></html>"}
        result = lchk.run_checks(checks, files)
        self.assertFalse(result["passed"])

    def test_file_exists(self):
        checks = [{"type": "file_exists", "path": "style.css"}]
        result = lchk.run_checks(checks, {})
        self.assertFalse(result["passed"])
        result2 = lchk.run_checks(checks, {"style.css": "body{}"})
        self.assertTrue(result2["passed"])


if __name__ == "__main__":
    unittest.main()
