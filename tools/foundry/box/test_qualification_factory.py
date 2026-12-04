import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import qualification_factory as factory

class FactoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.box = self.root / factory.BOX
        self.box.mkdir(parents=True)
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        (self.box/'qualification_factory.py').write_bytes(Path(factory.__file__).read_bytes())
        manifest = {'version':1, 'suites':{'fixture':{'modules':['test_fixture'], 'timeout_seconds':2, 'expected_count':1}}}
        (self.box/'qualification_suites.json').write_text(json.dumps(manifest))
        self.patch = patch.object(factory, 'ROOT', self.root)
        self.patch.start(); self.addCleanup(self.patch.stop)

    def git(self, *args):
        return subprocess.check_output(['git','-C',str(self.root),*args], stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, source):
        (self.box/'test_fixture.py').write_text(source)
        self.git('add', '.')
        self.git('commit', '-qm', 'fixture')
        return self.git('rev-parse', 'HEAD')

    def test_success_and_fail_are_observed(self):
        sha = self.commit('import unittest\nclass T(unittest.TestCase):\n def test_one(self): self.assertTrue(True)\n')
        receipt = factory.run(sha, 'fixture')
        self.assertEqual((receipt['classification'], receipt['exit_code']), ('passed', 0))
        self.assertIn('Ran 1 test', receipt['stderr'])
        sha = self.commit('import unittest\nclass T(unittest.TestCase):\n def test_one(self): self.fail("observed")\n')
        receipt = factory.run(sha, 'fixture')
        self.assertEqual(receipt['classification'], 'test_or_execution_failure')
        self.assertIn('observed', receipt['stderr'])

    def test_timeout(self):
        sha = self.commit('import unittest,time\nclass T(unittest.TestCase):\n def test_wait(self): time.sleep(30)\n')
        receipt = factory.run(sha, 'fixture')
        self.assertEqual(receipt['classification'], 'timeout')
        self.assertLess(receipt['elapsed_seconds'], 10)

    def test_empty_suite_rejected(self):
        receipt = factory.run(self.commit(''), 'fixture')
        self.assertNotEqual(receipt['classification'], 'passed')

    def test_skipped_suite_rejected(self):
        source = 'import unittest\nclass T(unittest.TestCase):\n @unittest.skip("no")\n def test_one(self): pass\n'
        receipt = factory.run(self.commit(source), 'fixture')
        self.assertEqual(receipt['exit_code'], 0)
        self.assertEqual(receipt['classification'], 'incomplete_or_unexpected_suite')

    def test_runner_mismatch_and_short_revision(self):
        sha = self.commit('')
        (self.box/'qualification_factory.py').write_text('different')
        self.git('add', '.'); self.git('commit','-qm','different runner')
        with self.assertRaisesRegex(ValueError, 'differs'):
            factory.run(self.git('rev-parse','HEAD'), 'fixture')
        with self.assertRaisesRegex(ValueError, 'full exact'):
            factory.run(sha[:8], 'fixture')

    def test_symlink_source_rejected_before_extraction(self):
        self.commit('')
        (self.box/'escape').symlink_to('/tmp')
        self.git('add', '.'); self.git('commit','-qm','symlink')
        with self.assertRaisesRegex(ValueError, 'non-regular'):
            factory.run(self.git('rev-parse','HEAD'), 'fixture')

if __name__ == '__main__': unittest.main()
