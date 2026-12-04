import base64
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from box_entry import MAX_ENCODED, MAX_STAGED, decode_arg, read_staged

HERE = Path(__file__).resolve().parent


class BoxEntryTests(unittest.TestCase):
    def test_decode_exact_payload(self):
        raw = b'{"coverage":{},"record":{}}'
        self.assertEqual(decode_arg(base64.b64encode(raw).decode()), raw)

    def test_reject_invalid_or_oversized_argument(self):
        for value in ('', '!!!!', 'e30', 'é', 'A' * (MAX_ENCODED + 1)):
            with self.subTest(value=value[:8]), self.assertRaises(ValueError):
                decode_arg(value)

    def test_isolated_entry_matches_fixed_handler(self):
        raw = b'{"coverage":{},"record":{}}'
        direct = subprocess.run([sys.executable, '-I', str(HERE / 'handler.py')],
                                input=raw, capture_output=True, check=True)
        encoded = base64.b64encode(raw).decode()
        entry = subprocess.run([sys.executable, '-I', str(HERE / 'box_entry.py'), encoded],
                               capture_output=True, check=True)
        self.assertEqual(json.loads(entry.stdout), json.loads(direct.stdout))

    def test_cli_rejects_extra_arguments(self):
        result = subprocess.run([sys.executable, '-I', str(HERE / 'box_entry.py'), 'e30=', 'extra'],
                                capture_output=True)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, b'')

    def test_staged_bytes_are_bound_to_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'input'
            raw = b'{"coverage":{},"record":{}}'
            p.write_bytes(raw)
            digest = hashlib.sha256(raw).hexdigest()
            self.assertEqual(read_staged(p, digest), raw)
            p.write_bytes(b'tampered')
            with self.assertRaisesRegex(ValueError, 'integrity'):
                read_staged(p, digest)
            p.write_bytes(b'x' * (MAX_STAGED + 1))
            with self.assertRaisesRegex(ValueError, 'staged input'):
                read_staged(p, digest)

    def test_staged_symlink_and_bad_digest_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / 'target'
            target.write_bytes(b'private')
            link = Path(tmp) / 'link'
            os.symlink(target, link)
            with self.assertRaises(OSError):
                read_staged(link, hashlib.sha256(b'private').hexdigest())
            with self.assertRaises(ValueError):
                read_staged(target, '../bad')
