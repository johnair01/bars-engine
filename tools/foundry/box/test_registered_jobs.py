import tempfile
import unittest
from pathlib import Path
import registered_jobs as r
from execution_contract import validate
from isolation_plan import container_argv
from test_execution_contract import request

def node_request(**changes):
    job = r.load()["qualify-mcp-compact"]
    return dict(request(), argv=list(job["argv"]), cwd=job["cwd"], timeout=240, **changes)

class RegisteredJobTests(unittest.TestCase):
    def test_python_passes(self):
        self.assertEqual(r.authorize(request()), "python3")
    def test_registered_node_passes(self):
        self.assertEqual(r.authorize(validate(node_request())), "qualify-mcp-compact")
    def test_browser_verify_is_registered(self):
        job = r.load()["browser-verify-qualifying"]
        self.assertEqual(r.authorize(validate(dict(request(), argv=list(job["argv"]), cwd=job["cwd"], timeout=job["maxTimeout"]))),
                         "browser-verify-qualifying")
    def test_free_form_node_refused(self):
        for argv in (["node", "-e", "require('fs')"], ["node"], ["node", "node_modules/vitest/vitest.mjs", "run"],
                     r.load()["qualify-mcp-compact"]["argv"] + ["--coverage"]):
            with self.subTest(argv=argv), self.assertRaises(ValueError):
                r.authorize(validate(dict(node_request(), argv=argv)))
    def test_other_cwd_or_longer_timeout_refused(self):
        with self.assertRaises(ValueError):
            r.authorize(validate(dict(node_request(), cwd="src")))
        with self.assertRaises(ValueError):
            r.authorize(validate(dict(node_request(), timeout=301)))
    def test_bad_registry_refused(self):
        with tempfile.TemporaryDirectory() as t:
            f = Path(t) / "j.json"
            f.write_text('{"jobs":{"x":{"runtime":"node","argv":["sh","-c","id"],"cwd":".","maxTimeout":5}}}')
            with self.assertRaises(ValueError):
                r.load(f)
    def _seal(self, root):
        ws = root / "ws"; ws.mkdir(); (ws / "package-lock.json").write_text("{}")
        deps = root / "deps"; deps.mkdir()
        base = deps / r.lock_sha256(ws); nm = base / "node_modules"; nm.mkdir(parents=True)
        (nm / "vitest.js").write_text("ok"); (nm / "sub").mkdir(); (nm / "sub" / "a.js").write_text("a")
        (base / "node_modules.sha256").write_text(r.tree_digest(nm))
        return ws, deps, nm, base
    def test_deps_by_lock_hash_sealed(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); ws, deps, nm, _ = self._seal(root)
            self.assertEqual(r.deps_dir(deps, ws, owner_uid=nm.stat().st_uid), nm)
    def test_missing_provisioning_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); ws = root / "ws"; ws.mkdir(); (ws / "package-lock.json").write_text("{}")
            deps = root / "deps"; deps.mkdir()
            with self.assertRaisesRegex(ValueError, "no prebuilt"):
                r.deps_dir(deps, ws)
    def test_tampered_file_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); ws, deps, nm, _ = self._seal(root)
            (nm / "vitest.js").write_text("evil")
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                r.deps_dir(deps, ws, owner_uid=nm.stat().st_uid)
    def test_added_file_symlink_missing_seal_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); ws, deps, nm, base = self._seal(root); uid = nm.stat().st_uid
            (nm / "extra.js").write_text("x")
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                r.deps_dir(deps, ws, owner_uid=uid)
            (nm / "extra.js").unlink(); (nm / "ln").symlink_to("/etc/passwd")
            with self.assertRaises(ValueError):
                r.deps_dir(deps, ws, owner_uid=uid)
            (nm / "ln").unlink(); (base / "node_modules.sha256").unlink()
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                r.deps_dir(deps, ws, owner_uid=uid)
    def test_wrong_owner_or_writable_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); ws, deps, nm, _ = self._seal(root); uid = nm.stat().st_uid
            with self.assertRaisesRegex(ValueError, "sealed read-only"):
                r.deps_dir(deps, ws, owner_uid=uid + 1)
            nm.chmod(0o777)
            with self.assertRaisesRegex(ValueError, "sealed read-only"):
                r.deps_dir(deps, ws, owner_uid=uid)
    def test_other_lockfile_gets_no_deps(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); ws, deps, nm, _ = self._seal(root)
            (ws / "package-lock.json").write_text('{"changed":1}')
            with self.assertRaisesRegex(ValueError, "no prebuilt"):
                r.deps_dir(deps, ws, owner_uid=nm.stat().st_uid)
    def test_plan_mounts_deps_read_only_for_node(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve()
            ws = root / "ws"; ws.mkdir(); (ws / "node_modules").mkdir()
            d = root / "d"; d.mkdir()
            image = "localhost/node@sha256:" + "a" * 64
            argv = container_argv(node_request(), image=image, workspace=ws, job_id="test-job-00000001", deps=d)
            self.assertIn("--mount=type=bind,src=%s,target=/workspace/node_modules,ro=true" % d, argv)
            self.assertIn("--entrypoint=/usr/local/bin/node", argv)
            self.assertIn("--network=none", argv)
            with self.assertRaises(ValueError):
                container_argv(dict(request(), cwd="."), image=image, workspace=ws, job_id="test-job-00000001", deps=d)

    def test_browser_verify_writes_outside_the_read_only_workspace(self):
        job = r.load()["browser-verify-qualifying"]
        out = job["argv"][job["argv"].index("--out") + 1]
        self.assertTrue(out.startswith("/tmp/"), out)
        self.assertIn("HEAD", job["note"])

if __name__ == "__main__":
    unittest.main()
