import tempfile
import unittest
from pathlib import Path
from isolation_plan import container_argv
from test_execution_contract import request

class IsolationPlanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.image = "localhost/bars-runtime@sha256:" + "a"*64
        self.job = "test-job-00000001"
    def plan(self, **changes):
        args = dict(image=self.image, workspace=self.root, job_id=self.job)
        args.update(changes)
        return container_argv(dict(request(), cwd="."), **args)
    def test_flags(self):
        argv = self.plan()
        for flag in ("--network=none","--read-only","--cap-drop=ALL","--pull=never","--unsetenv-all","--security-opt=no-new-privileges"):
            self.assertIn(flag, argv)
        self.assertEqual(argv[-3:], ["-B","-m","unittest"])
    def test_browser_profile_is_registered_and_source_stays_read_only(self):
        from registered_jobs import load
        job=load()['browser-verify-first-spark']
        raw=dict(request(), argv=job['argv'], cwd=job['cwd'], timeout=300)
        deps=self.root/'deps'; deps.mkdir()
        for name in ('node_modules','.local-dev','.next'):
            (self.root/name).mkdir()
        argv=container_argv(raw,image=self.image,workspace=self.root,job_id=self.job,deps=deps,browser_commit=raw['commit'])
        self.assertIn('--network=none',argv)
        self.assertIn('--read-only',argv)
        self.assertIn('--mount=type=bind,src='+str(self.root)+',target=/workspace,ro=true',argv)
        self.assertIn('--mount=type=bind,src='+str(self.root/'.next')+',target=/workspace/.next,rw=true',argv)
        with self.assertRaises(ValueError):
            container_argv(raw,image=self.image,workspace=self.root,job_id=self.job,deps=deps,browser_commit='f'*40)
    def test_unpinned_image(self):
        with self.assertRaises(ValueError):
            self.plan(image="runtime:latest")
    def test_bad_job_id(self):
        with self.assertRaises(ValueError):
            self.plan(job_id="../escape")
    def test_symlink_escape(self):
        with tempfile.TemporaryDirectory() as outside:
            (self.root/"escape").symlink_to(outside, target_is_directory=True)
            with self.assertRaises(ValueError):
                container_argv(dict(request(),cwd="escape"),image=self.image,workspace=self.root,job_id=self.job)

if __name__ == "__main__":
    unittest.main()
