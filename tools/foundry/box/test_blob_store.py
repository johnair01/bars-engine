import hashlib
import os
import tempfile
import unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from blob_store import BlobStore

class BlobTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)/"store"
        self.root.mkdir(mode=0o700)
        self.store=BlobStore(self.root,max_bytes=8,total_bytes=12,max_objects=3)
        self.addCleanup(self.store.close)

    def test_binary_empty_dedup(self):
        for data in (b"",b"\x00\xff"):
            r=self.store.put(data)
            self.assertEqual(r,self.store.put(data))
            self.assertEqual(self.store.read_verified(r["sha256"]),data)
        self.assertEqual(len(list(self.root.iterdir())),2)

    def test_limits(self):
        with self.assertRaises(ValueError): self.store.put(b"x"*9)
        self.store.put(b"x"*8)
        with self.assertRaises(ValueError): self.store.put(b"y"*5)
        self.store.put(b"")
        self.store.put(b"z")
        with self.assertRaises(ValueError): self.store.put(b"a")

    def test_corruption(self):
        r=self.store.put(b"abc")
        p=self.root/r["sha256"]
        p.chmod(0o600)
        p.write_bytes(b"bad")
        with self.assertRaises(ValueError): self.store.put(b"abc")
        self.assertEqual(p.read_bytes(),b"bad")

    def test_paths(self):
        with self.assertRaises(ValueError): self.store.read_verified("../outside")
        digest=hashlib.sha256(b"abc").hexdigest()
        (self.root/digest).symlink_to("/dev/null")
        with self.assertRaises(OSError): self.store.read_verified(digest)
        with self.assertRaises(ValueError): self.store.put(b"abc")

    def test_directory_replacement(self):
        old=self.root.with_name("old")
        self.root.rename(old)
        self.root.mkdir(mode=0o700)
        r=self.store.put(b"abc")
        self.assertTrue((old/r["sha256"]).exists())
        self.assertFalse((self.root/r["sha256"]).exists())

    def test_abandoned_pending(self):
        p=self.root/(".pending-"+"a"*32)
        p.write_bytes(b"abandoned")
        self.store.put(b"abc")
        self.assertFalse(p.exists())

    def test_concurrent_quota(self):
        def write(i):
            with BlobStore(self.root,max_bytes=8,total_bytes=12,max_objects=3) as store:
                try:
                    store.put(bytes([i])*4)
                    return True
                except ValueError:
                    return False
        with ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(write,range(16)))
        self.assertEqual(sum(results),3)
        self.assertEqual(len(list(self.root.iterdir())),3)

if __name__=="__main__":
    unittest.main()
