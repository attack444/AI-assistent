"""Tests for code_validator.py — базовый линтинг перед сохранением/деплоем.

Требует Node.js + code_validator/node_modules/eslint (см.
project/deploy/Dockerfile) для JS/JSX-тестов; HTML/CSS-тесты работают на
чистом Python и должны проходить всегда.
"""
from __future__ import annotations

import shutil
import unittest

import code_validator as cv

_HAS_NODE = shutil.which("node") is not None


class LintHtmlTests(unittest.TestCase):
    def test_valid_html(self):
        result = cv.lint_code("a.html", "<html><body><div><p>Hi</p></div></body></html>")
        self.assertTrue(result["valid"])
        self.assertEqual(result["errors"], [])

    def test_unclosed_tag(self):
        result = cv.lint_code("a.html", "<html><body><div><p>Hi</p></body></html>")
        self.assertFalse(result["valid"])
        self.assertTrue(any("div" in e for e in result["errors"]))

    def test_mismatched_tags(self):
        result = cv.lint_code("a.html", "<div><span>Hi</div>")
        self.assertFalse(result["valid"])

    def test_void_tags_not_required_to_close(self):
        result = cv.lint_code("a.html", "<div>Hi<br><img src='x.png'></div>")
        self.assertTrue(result["valid"])


class LintCssTests(unittest.TestCase):
    def test_valid_css(self):
        result = cv.lint_code("a.css", "body { color: red; }")
        self.assertTrue(result["valid"])

    def test_bad_at_rule(self):
        result = cv.lint_code("a.css", "@")
        self.assertFalse(result["valid"])


@unittest.skipUnless(_HAS_NODE, "node недоступен в этом окружении")
class LintJsTests(unittest.TestCase):
    def test_valid_js(self):
        result = cv.lint_code("a.js", "function add(a,b){return a+b;}")
        self.assertTrue(result["valid"], result["errors"])

    def test_broken_js_unclosed_brace(self):
        result = cv.lint_code("a.js", "function add(a,b){return a+b;")
        self.assertFalse(result["valid"])
        self.assertTrue(result["errors"])

    def test_valid_jsx(self):
        result = cv.lint_code("App.jsx", 'function App(){ return <div className="a"><span>Hi</span></div>; }')
        self.assertTrue(result["valid"], result["errors"])

    def test_broken_jsx_mismatched_tags(self):
        result = cv.lint_code("App.jsx", 'function App(){ return <div><span>Hi</div>; }')
        self.assertFalse(result["valid"])


class UnknownExtensionTests(unittest.TestCase):
    def test_unknown_extension_never_blocks(self):
        result = cv.lint_code("data.json", "{not valid json at all")
        self.assertTrue(result["valid"])


@unittest.skipUnless(_HAS_NODE, "node недоступен в этом окружении")
class ValidateAndFixTests(unittest.TestCase):
    BROKEN_JS = "function add(a,b){return a+b;"
    FIXED_JS = "function add(a,b){return a+b;}"

    def test_fixes_on_second_attempt(self):
        calls = []

        def ask_ai(prompt, error):
            calls.append(error)
            return self.BROKEN_JS if len(calls) < 2 else self.FIXED_JS

        result = cv.validate_and_fix("a.js", self.BROKEN_JS, ask_ai=ask_ai, max_attempts=3)
        self.assertTrue(result["ok"])
        self.assertEqual(result["content"], self.FIXED_JS)
        self.assertEqual(result["attempts"], 2)
        self.assertEqual(len(calls), 2)

    def test_never_fixes_within_limit_blocks_save(self):
        def never_fixes(prompt, error):
            return "still broken("

        result = cv.validate_and_fix("a.js", self.BROKEN_JS, ask_ai=never_fixes, max_attempts=3)
        self.assertFalse(result["ok"])
        self.assertIsNone(result["content"])
        self.assertEqual(result["attempts"], 3)
        self.assertTrue(result["error"])

    def test_without_ask_ai_fails_immediately_no_retries(self):
        result = cv.validate_and_fix("a.js", self.BROKEN_JS, ask_ai=None, max_attempts=3)
        self.assertFalse(result["ok"])
        self.assertEqual(result["attempts"], 1)

    def test_already_valid_returns_immediately_zero_attempts(self):
        result = cv.validate_and_fix("a.js", self.FIXED_JS, ask_ai=lambda p, e: "should not be called", max_attempts=3)
        self.assertTrue(result["ok"])
        self.assertEqual(result["attempts"], 0)

    def test_non_lintable_extension_passes_through_untouched(self):
        result = cv.validate_and_fix("data.json", "{broken", ask_ai=lambda p, e: "x", max_attempts=3)
        self.assertTrue(result["ok"])
        self.assertEqual(result["content"], "{broken")


if __name__ == "__main__":
    unittest.main()
