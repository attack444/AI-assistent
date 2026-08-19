#!/usr/bin/env python3
"""Regression: truncated chunked uploads."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT))

import panel_uploads as pup  # noqa: E402


class ChunkUploadSizeTests(unittest.TestCase):
    def test_short_chunk_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            meta = pup.init_upload(
                root,
                filename="dump.sql",
                size=100,
                chunk_size=50,
            )
            uid = meta["upload_id"]
            pup.save_chunk(root, uid, 0, b"a" * 50)
            with self.assertRaises(ValueError) as ctx:
                pup.save_chunk(root, uid, 1, b"b" * 10)
            self.assertIn("ждали 50", str(ctx.exception))

    def test_assemble_rejects_size_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            meta = pup.init_upload(
                root,
                filename="site.zip",
                size=100,
                chunk_size=50,
                total_chunks=2,
            )
            uid = meta["upload_id"]
            upload_dir, loaded = pup.load_meta(root, uid)
            # Bypass save_chunk guards to simulate older truncated parts on disk.
            (upload_dir / pup.CHUNK_DIR / "000000.part").write_bytes(b"a" * 50)
            (upload_dir / pup.CHUNK_DIR / "000001.part").write_bytes(b"b" * 10)
            loaded["received"] = [0, 1]
            pup.save_meta(upload_dir, loaded)
            with self.assertRaises(ValueError) as ctx:
                pup.assemble(root, uid)
            self.assertIn("заявлено 100", str(ctx.exception))

    def test_assemble_exact_size_ok(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            meta = pup.init_upload(
                root,
                filename="dump.sql",
                size=100,
                chunk_size=40,
            )
            uid = meta["upload_id"]
            pup.save_chunk(root, uid, 0, b"a" * 40)
            pup.save_chunk(root, uid, 1, b"b" * 40)
            pup.save_chunk(root, uid, 2, b"c" * 20)
            out = pup.assemble(root, uid)
            self.assertEqual(out.stat().st_size, 100)


if __name__ == "__main__":
    unittest.main()
