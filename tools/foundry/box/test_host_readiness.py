import subprocess
import tempfile
import unittest
from pathlib import Path
from host_readiness import observe

REV='a'*40
class HostTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/'approvals'
    def run_probe(self,argv,**kwargs):
        return subprocess.CompletedProcess(argv,0,'commit\n' if 'cat-file' in argv else 'active\n','private diagnostic')
    def test_present(self):
        self.path.write_text(REV+'\n')
        r=observe(REV,self.path,run=self.run_probe)
        self.assertEqual((r['broker_allowlist'],r['trusted_mirror'],r['broker_service']),('present','present','active'))
        self.assertNotIn('private diagnostic',str(r))
    def test_absent(self):
        self.path.write_text('b'*40)
        self.assertEqual(observe(REV,self.path,run=self.run_probe)['broker_allowlist'],'absent')
    def test_missing(self):
        self.assertEqual(observe(REV,self.path,run=self.run_probe)['broker_allowlist'],'unknown')
    def test_malformed(self):
        self.path.write_text('not-a-commit')
        self.assertEqual(observe(REV,self.path,run=self.run_probe)['broker_allowlist'],'unknown')
    def test_timeout(self):
        def timeout(argv,**kw): raise subprocess.TimeoutExpired(argv,5)
        r=observe(REV,self.path,run=timeout)
        self.assertEqual((r['trusted_mirror'],r['broker_service']),('unknown','unknown'))
    def test_git_failure(self):
        def failed(argv,**kw): return subprocess.CompletedProcess(argv,128,'','denied')
        self.assertEqual(observe(REV,self.path,run=failed)['trusted_mirror'],'unknown')
    def test_invalid_revision(self):
        with self.assertRaises(ValueError): observe('main',self.path,run=self.run_probe)
