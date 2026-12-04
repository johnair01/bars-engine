import base64
import json
import subprocess
import sys
import unittest
from pathlib import Path

from box_entry import MAX_ENCODED, decode_arg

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
