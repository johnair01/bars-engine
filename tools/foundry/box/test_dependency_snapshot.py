import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from dependency_snapshot import resolve_snapshot

class SnapshotTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.commit='a'*40
        self.image='docker.io/library/node@sha256:'+'b'*64
        self.workspace=self.root/'workspace'
        self.workspace.mkdir()
        lock=self.workspace/'package-lock.json'
        lock.write_text('{}')
        self.snapshot=self.root/self.commit
        self.snapshot.mkdir()
        (self.snapshot/'node_modules').mkdir()
        self.manifest=self.snapshot/'manifest.json'
        self.manifest.write_text(json.dumps(dict(commit=self.commit,image=self.image,lockSha256=hashlib.sha256(lock.read_bytes()).hexdigest())))
    def resolve(self):
        return resolve_snapshot(self.root,self.workspace,self.commit,self.image)
    def test_lock_mismatch(self):
        (self.workspace/'package-lock.json').write_text('changed')
        with self.assertRaisesRegex(ValueError,'provenance'):
            self.resolve()
    def test_image_mismatch(self):
        self.image='wrong'
        with self.assertRaisesRegex(ValueError,'provenance'):
            self.resolve()
    def test_manifest_symlink(self):
        target=self.root/'other.json'
        self.manifest.rename(target)
        self.manifest.symlink_to(target)
        with self.assertRaisesRegex(ValueError,'manifest'):
            self.resolve()
    def test_missing_snapshot(self):
        self.commit='c'*40
        with self.assertRaises(FileNotFoundError):
            self.resolve()
    def test_untrusted_tree(self):
        (self.snapshot/'node_modules').chmod(0o777)
        with self.assertRaisesRegex(ValueError,'root-owned'):
            self.resolve()

if __name__=='__main__':
    unittest.main()
