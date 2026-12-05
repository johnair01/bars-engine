"""Linux process-level storage qualification; not a power-loss simulation."""
import multiprocessing as mp
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from blob_store import BlobStore

def writer(root,i,q):
    with BlobStore(root,max_bytes=8,total_bytes=12,max_objects=3) as store:
        try:
            store.put(bytes([i])*4)
            q.put(True)
        except ValueError:
            q.put(False)

def interrupted(root,after):
    original=os.link
    def stop(*args,**kwargs):
        if after:
            original(*args,**kwargs)
        os._exit(73)
    with BlobStore(root) as store, patch("blob_store.os.link",stop):
        store.put(b"proof")

class ProcessTests(unittest.TestCase):
    def test_contention(self):
        with tempfile.TemporaryDirectory() as root:
            ctx=mp.get_context("spawn")
            q=ctx.Queue()
            workers=[ctx.Process(target=writer,args=(root,i,q)) for i in range(16)]
            try:
                for p in workers: p.start()
                for p in workers:
                    p.join(20)
                    self.assertEqual(p.exitcode,0)
                self.assertEqual(sum(q.get(timeout=2) for _ in workers),3)
                self.assertEqual(len(os.listdir(root)),3)
            finally:
                for p in workers:
                    if p.is_alive(): p.kill(); p.join()
                q.close()
    def test_interruption(self):
        for after in (False,True):
            with self.subTest(after=after), tempfile.TemporaryDirectory() as root:
                p=mp.get_context("spawn").Process(target=interrupted,args=(root,after))
                p.start()
                p.join(20)
                if p.is_alive(): p.kill(); p.join()
                self.assertEqual(p.exitcode,73)
                self.assertEqual(sum(not x.startswith(".pending-") for x in os.listdir(root)),int(after))
                with BlobStore(root) as store:
                    r=store.put(b"proof")
                    self.assertEqual(store.read_verified(r["sha256"]),b"proof")
                self.assertEqual(os.listdir(root),[r["sha256"]])

if __name__=="__main__":
    unittest.main()
