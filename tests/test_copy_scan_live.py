"""scripts/copy_scan_live.py and `copy-scan.py --live` / `--check-bytes`: deterministic, no network."""
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import copy_scan_live as cl  # noqa: E402

spec = importlib.util.spec_from_file_location("copy_scan", ROOT / "scripts/copy-scan.py")
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)

HEAD = "<!doctype html><html lang=\"en\"><head><title>A page</title><style>.a{color:#fff;}</style></head><body>"
TAIL = "</body></html>"
CLEAN = (HEAD + "<p>Mara hands you a trowel. Plant one seed in the north plot today.</p>"
         "<script>const NPC={mara:'Tobe has the red watering can by the gate.'};document.querySelector('#plot-1 .seed');"
         "fetch('/api/state.json');</script>" + TAIL).encode()
DEFECT = (HEAD + "<p>Wendell builds a game about allyship, and this Patreon pays for his time.</p>"
          "<script>say('Find one person who can show you how, and ask them.');</script>" + TAIL).encode()


def scan(raw, route="r", status=200, ctype="text/html; charset=utf-8"):
    return cl.scan_page(route, raw, cs.scan_text, [], status=status, ctype=ctype)


class Classify(unittest.TestCase):
    def test_clean_page_is_a_game_with_no_findings(self):
        r = scan(CLEAN)
        self.assertEqual((r["kind"], r["findings"]), ("game", []))
        self.assertGreaterEqual(r["visible_segments"], 2)

    def test_defective_page_reports_visible_and_script_copy_with_source_ids(self):
        r = scan(DEFECT, "patreon-demo")
        self.assertEqual([f["label"] for f in r["findings"]], ["trailing and", "trailing and"])
        self.assertEqual({f["where"] for f in r["findings"]}, {"visible", "script"})
        self.assertTrue(all(f["id"].startswith("patreon-demo:") for f in r["findings"]))

    def test_source_id_is_stable_across_runs_and_changes_with_the_sentence(self):
        a = [f["id"] for f in scan(DEFECT, "x")["findings"]]
        b = [f["id"] for f in scan(DEFECT, "x")["findings"]]
        self.assertEqual(a, b)
        self.assertNotEqual(cl.source_id("x", 3, "One, and two."), cl.source_id("x", 3, "One, and three."))

    def test_failed_fetch_is_not_a_copy_finding(self):
        for status in (404, 500, None):
            r = scan(b"", status=status)
            self.assertEqual(r["kind"], "fetch-failed")
            self.assertEqual(r["findings"], [])

    def test_non_game_bodies(self):
        self.assertEqual(scan(b'{"error":"nope"}', ctype="application/json")["kind"], "non-game")
        self.assertEqual(scan(b"", ctype="text/html")["kind"], "non-game")
        stub = (HEAD + "<p>Loading</p><script>location.replace('/live/x/index.html')</script>" + TAIL).encode()
        r = scan(stub)
        self.assertEqual(r["kind"], "non-game")
        self.assertIn("no player copy", r["reason"])
        err = b"<!doctype html><html><head><title>404 Not Found</title></head><body>gone</body></html>"
        self.assertEqual(scan(err)["kind"], "non-game")

    def test_failures_counts_the_two_facts_apart(self):
        recs = [scan(CLEAN), scan(DEFECT), scan(b"", status=404)]
        self.assertEqual(cl.failures(recs), (1, 2))


class Visible(unittest.TestCase):
    def test_hidden_text_is_not_a_finding(self):
        page = (HEAD + "<p>Mara hands you a trowel. Plant one seed in the north plot today.</p>"
                "<div style='display:none'>Debug panel, and the secret state shows here.</div>"
                "<span hidden>Spare text, and more spare text goes here.</span>"
                "<p aria-hidden='true'>Decoration, and more decoration for screens only.</p>" + TAIL).encode()
        r = scan(page)
        self.assertEqual(r["findings"], [])
        self.assertEqual(len(r["hidden_findings"]), 3)
        self.assertEqual(r["hidden_segments"], 3)

    def test_implementation_strings_are_skipped(self):
        page = (HEAD + "<p>Mara hands you a trowel. Plant one seed in the north plot today.</p><script>"
                "const css='.card .row > span{margin:0 4px;color:red}';const sel='#plot-1 .seed, and .other';"
                "const u='/api/work/tick and then more.json';const k='PLAYER_STATE_KEY and more';</script>" + TAIL).encode()
        r = scan(page)
        self.assertEqual(r["findings"], [])
        self.assertGreaterEqual(r["skipped_implementation"], 3)

    def test_style_and_template_text_is_never_copy(self):
        page = (HEAD + "<p>Mara hands you a trowel. Plant one seed in the north plot today.</p>"
                "<template><p>Left over, and unused template text here.</p></template>" + TAIL).encode()
        self.assertEqual(scan(page)["findings"], [])

    def test_markup_built_in_script_reads_as_its_text_and_is_deduplicated(self):
        page = (HEAD + "<p>Wendell builds a game about allyship, and this Patreon pays for his time.</p><script>"
                "el.innerHTML='<p style=\"margin:0\">Wendell builds a game about allyship, and this Patreon pays for his time.</p>';"
                "</script>" + TAIL).encode()
        r = scan(page)
        self.assertEqual(len(r["findings"]), 1)
        self.assertNotIn("<p", r["findings"][0]["sentence"])

    def test_script_close_tag_text_inside_a_string_does_not_fault_the_page(self):
        page = (HEAD + "<p>Mara hands you a trowel. Plant one seed in the north plot today.</p><script>"
                "const DEVTAG=DEV?'<script>window.__DEV=1<\\/script>':'';</script>" + TAIL).encode()
        self.assertEqual(scan(page)["kind"], "game")


class Bytes(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(cl.validate_bytes(CLEAN), [])

    def test_faults(self):
        cases = {
            b"": "empty",
            CLEAN[:-20]: "cut off",
            b"\xef\xbb\xbf" + CLEAN: "byte-order mark",
            CLEAN.replace(b"Mara", b"Ma\x00ra"): "NUL",
            CLEAN.replace(b"Mara", b"Ma\xffra"): "UTF-8",
            CLEAN.replace(b"Mara", "Ma�ra".encode()): "U+FFFD",
            b"Just some text, not a page.": "doctype",
            HEAD.encode() + b"<script>var a=1;": "never closes",
        }
        for raw, word in cases.items():
            faults = cl.validate_bytes(raw)
            self.assertTrue(any(word in f for f in faults), (word, faults))

    def test_check_bytes_stops_on_a_fault_before_scanning(self):
        r = cl.check_bytes("r", CLEAN[:-20], cs.scan_text, [])
        self.assertEqual(r["kind"], "invalid-bytes")
        self.assertEqual(cl.check_bytes("r", DEFECT, cs.scan_text, [])["kind"], "game")


class Runner(unittest.TestCase):
    def run_live(self, pages, strict=True, games=None, receipt=None):
        def fetch(url):
            return pages.get(url.split("/live/")[1].split("/index.html")[0], (None, "", b"offline"))
        out = io.StringIO()
        with redirect_stdout(out):
            code = cs.run_live(games or list(pages), [], strict, receipt, fetch=fetch)
        return code, out.getvalue()

    def test_receipt_one_row_per_route_and_json(self):
        html = "text/html"
        pages = {"a": (200, html, CLEAN), "b": (200, html, DEFECT), "c": (404, html, b""), "d": (None, "", b"offline")}
        with tempfile.TemporaryDirectory() as d:
            code, text = self.run_live(pages, receipt=str(Path(d) / "r.json"))
            data = json.loads((Path(d) / "r.json").read_text())
        self.assertEqual(code, 1)
        self.assertEqual([r["kind"] for r in data], ["game", "game", "fetch-failed", "fetch-failed"])
        self.assertEqual(sum(len(r["findings"]) for r in data), 2)
        self.assertIn("4 routes: 2 game pages, 2 fetch-failed or non-game; 2 copy findings", text)

    def test_clean_run_passes_strict(self):
        self.assertEqual(self.run_live({"a": (200, "text/html", CLEAN)})[0], 0)

    def test_report_only_never_fails(self):
        self.assertEqual(self.run_live({"a": (200, "text/html", DEFECT)}, strict=False)[0], 0)

    def test_duplicate_route_in_the_manifest_is_named_and_fetched_once(self):
        code, text = self.run_live({"a": (200, "text/html", CLEAN)}, games=["a", "a"])
        self.assertIn("lists a route twice: a", text)
        self.assertIn("1 routes", text)

    def test_manifest_count_matches_reported_routes(self):
        games = cs.live_manifest()
        self.assertEqual(len(games), len(set(games)))
        code, text = self.run_live({g: (200, "text/html", CLEAN) for g in games})
        self.assertIn(f"{len(games)} routes", text)


if __name__ == "__main__":
    unittest.main()
