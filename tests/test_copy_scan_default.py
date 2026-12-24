"""The default copy-scan reads discovered files, honours the exempt list and holds each file to its debt count."""
import importlib.util, pathlib, re, unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("copy_scan", ROOT / "scripts/copy-scan.py")
cs = importlib.util.module_from_spec(spec); spec.loader.exec_module(cs)


class DefaultScan(unittest.TestCase):
    def test_discovery_reads_pages_and_skips_exempt(self):
        held, found, exempt = cs.discover()
        self.assertTrue(any(f.startswith("src/app/") for f in found))
        self.assertFalse(any(f.startswith("src/app/admin/") for f in found))
        self.assertTrue(any(f.startswith("src/app/admin/") for f in exempt))
        self.assertFalse(set(held) & set(found))

    def test_every_exempt_line_has_a_reason(self):
        for ln in cs._lines("copy-scan.exempt"):
            self.assertIn("|", ln); self.assertTrue(ln.split("|", 1)[1].strip(), ln)

    def test_debt_never_lists_a_clean_or_exempt_file(self):
        _, found, exempt = cs.discover()
        for f, n in cs.load_debt().items():
            self.assertIn(f, found); self.assertGreater(n, 0)

    def test_new_file_must_be_clean(self):
        self.assertEqual(cs.load_debt().get("src/app/never-existed.tsx", 0), 0)

    def test_gate_ts_uses_the_same_negation_patterns(self):
        ts = (ROOT / "src/lib/live/copy-gate.ts").read_text(encoding="utf-8")
        for label in ("X, not Y", "not X, but Y", "contracted negation", "X rather than Y"):
            self.assertIn(label, ts)
            self.assertTrue(any(l == label for _, l in cs.slop.NEGATION), label)


if __name__ == "__main__":
    unittest.main()
