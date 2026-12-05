"""Reruns each rerunnable qualify script against its recorded evidence and checks the recorded digests.

Run from anywhere:  python3 tools/foundry/instruments/test_instruments.py
The qualify scripts are byte-identical to /opt/foundry/instruments and hard-code /root/foundry-commission-001;
this test copies them into a temp dir and points that path at ./stage (source/map.json, source/nav.mjs) in memory.
The architect qualify scripts need a 23 MB prior receipt (commission001c2.json) that is not in the repo; they are skipped.
"""
import hashlib, json, os, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ST = HERE / "spatial-transformer"
CASES = {"qualify.py": "st001ab", "qualify001c.py": "st001c", "qualify001c1.py": "st001c1", "qualify002a1.py": "st002a1"}
EVIDENCE_SHA256 = json.loads((HERE / "evidence-digests.json").read_text())


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


class Qualify(unittest.TestCase):
    def test_committed_evidence_digests(self):
        for rel, want in EVIDENCE_SHA256.items():
            self.assertEqual(sha(HERE / rel), want, rel)

    def test_rerun_spatial_transformer_qualify(self):
        for script, name in CASES.items():
            with self.subTest(script=script), tempfile.TemporaryDirectory() as tmp:
                tmp = Path(tmp)
                for f in ST.glob("*.py"):
                    shutil.copy(f, tmp)
                shutil.copytree(ST / "evidence", tmp / "evidence")
                text = (ST / script).read_text().replace("/root/foundry-commission-001", str(HERE / "stage"))
                (tmp / script).write_text(text)
                r = subprocess.run([sys.executable, "-B", script], cwd=tmp, capture_output=True, text=True, timeout=120)
                self.assertEqual(r.returncode, 0, r.stderr[-500:])
                receipt = json.loads((tmp / "evidence" / (name + ".json")).read_text())
                recorded = json.loads((ST / "evidence" / (name + ".json")).read_text())
                self.assertEqual(receipt["tests"], recorded["tests"], name)  # st001c records one failing check; it must stay identical
                self.assertEqual(sha(tmp / "evidence" / (name + ".html")), sha(ST / "evidence" / (name + ".html")), name + " viewer")
                self.assertEqual(json.loads(r.stdout[r.stdout.index("{"):])["viewerSha256"], sha(ST / "evidence" / (name + ".html")))


class Serve(unittest.TestCase):
    def test_http_service(self):
        import http.client, threading
        os.environ["FOUNDRY_TOOLS_TOKEN"] = "t"
        sys.path.insert(0, str(HERE))
        import serve
        from http.server import ThreadingHTTPServer
        srv = ThreadingHTTPServer(("127.0.0.1", 0), serve.Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()

        def call(method, path, body=None, tok="t"):
            c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1])
            h = {"Authorization": "Bearer " + tok} if tok else {}
            c.request(method, path, json.dumps(body) if body is not None else None, h)
            r = c.getresponse()
            return r.status, json.loads(r.read())
        try:
            self.assertEqual(call("GET", "/health", tok=None)[0], 200)
            self.assertEqual(call("POST", "/tool/greybox_recognize", {}, tok="bad")[0], 401)
            self.assertEqual(call("POST", "/tool/greybox_recognize", {})[0], 422)
            self.assertEqual(call("POST", "/tool/nope", {})[0], 404)
            space = {"id": "s1", "bounds": {"x0": 0, "x1": 10, "z0": 0, "z1": 10}, "objects": [{"id": "a", "bounds": {"x0": 1, "x1": 2, "z0": 1, "z1": 2}, "relationship": "interior"}]}
            code, out = call("POST", "/tool/greybox_recognize", {"space": space})
            self.assertEqual(code, 200, out)
            code, out = call("POST", "/tool/greybox_transform", {"space": space, "side": "x1", "delta": 2})
            self.assertEqual(code, 200, out)
            serve.MAX_BODY = 10
            self.assertEqual(call("POST", "/tool/greybox_recognize", {"space": space})[0], 413)
        finally:
            srv.shutdown()


if __name__ == "__main__":
    unittest.main()
