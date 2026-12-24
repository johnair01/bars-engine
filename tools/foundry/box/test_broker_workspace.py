import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import broker_workspace as w

class WorkspaceTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo=Path(self.tmp.name)/'repo'
        self.repo.mkdir()
        self.stage=Path(self.tmp.name)/'stage'
        self.stage.mkdir()
        self.git('init','-q')
        self.git('config','user.email','test@example.invalid')
        self.git('config','user.name','Proof')
        (self.repo/'fixture').write_text('hello')
        self.git('add','fixture')
        self.commit=self.save()
    def git(self,*args):
        return subprocess.check_output(['git','-C',str(self.repo),*args]).decode().strip()
    def save(self):
        self.git('commit','-qm','fixture')
        return self.git('rev-parse','HEAD')
    def prepare(self,commit=None,approved=None):
        c=commit or self.commit
        return w.prepare_workspace(self.repo/'.git',self.stage,c,{c} if approved is None else approved)
    def test_materialize_cleanup(self):
        with self.prepare() as p:
            self.assertEqual((p/'fixture').read_text(),'hello')
        self.assertFalse(p.exists())
    def test_unapproved(self):
        with self.assertRaises(ValueError), self.prepare(approved=set()): pass
    def test_limit(self):
        with patch.object(w,'MAX_BYTES',4):
            with self.assertRaises(ValueError), self.prepare(): pass
        self.assertEqual(list(self.stage.iterdir()),[])
    def test_gitlink(self):
        self.git('update-index','--add','--cacheinfo','160000,'+self.commit+',tools/spec-kit')
        c=self.save()
        with self.prepare(c) as p:
            self.assertFalse((p/'tools/spec-kit').exists())
        self.git('update-index','--add','--cacheinfo','160000,'+self.commit+',unexpected')
        with self.assertRaises(ValueError), self.prepare(self.save()): pass
    def test_symlink(self):
        (self.repo/'link').symlink_to('/etc/passwd')
        self.git('add','link')
        with self.assertRaises(ValueError), self.prepare(self.save()): pass
    def test_corrupt_blob(self):
        original=w.git
        def corrupt(m,*args):
            return b'xxxxx' if args[0]=='cat-file' else original(m,*args)
        with patch.object(w,'git',side_effect=corrupt):
            with self.assertRaises(ValueError), self.prepare(): pass

if __name__=='__main__': unittest.main()
