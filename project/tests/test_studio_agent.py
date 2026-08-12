"""Tests for NeoBrain Studio Pro agent gating and sandbox."""
from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import studio_agent as sa


class StudioAgentPlanTests(unittest.TestCase):
    def test_pro_and_owner_allowed(self):
        self.assertTrue(sa.can_use_agent("pro"))
        self.assertTrue(sa.can_use_agent("owner"))

    def test_free_starter_denied(self):
        self.assertFalse(sa.can_use_agent("free"))
        self.assertFalse(sa.can_use_agent("starter"))

    def test_tool_allowlist_excludes_shell(self):
        tools = sa.tool_allowlist_for_user("")
        self.assertIn("read_file", tools)
        self.assertIn("write_file", tools)
        self.assertNotIn("run_command", tools)
        self.assertNotIn("site_status", tools)
        self.assertNotIn("system_overview", tools)


class StudioAgentSiteTests(unittest.TestCase):
    def test_resolve_site_requires_valid_token(self):
        with tempfile.TemporaryDirectory() as tmp:
            sites = Path(tmp) / "sites"
            meta = Path(tmp) / "meta"
            sites.mkdir()
            meta.mkdir()
            name = "pabc1234"
            token = "secret-token-value"
            (sites / name).mkdir()
            import hashlib
            import json
            import time
            import public_deploy as pd

            with mock.patch.object(pd, "SITES_ROOT", sites), mock.patch.object(
                pd, "META_DIR", meta
            ):
                pd.save_meta(name, {
                    "token_hash": hashlib.sha256(token.encode()).hexdigest(),
                    "expires_at": time.time() + 3600,
                })
                root = sa.resolve_site_root(name, token)
                self.assertEqual(root, (sites / name).resolve())
                with self.assertRaises(PermissionError):
                    sa.resolve_site_root(name, "wrong")


if __name__ == "__main__":
    unittest.main()
