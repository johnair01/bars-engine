import hashlib
import unittest
from execution_evidence import StreamEvidence, seal_receipt

class EvidenceTests(unittest.TestCase):
    def test_truncation(self):
        s=StreamEvidence(4)
        s.feed(b"abc")
        s.feed(b"def")
        self.assertEqual(s.snapshot(),dict(text="abcd",bytes=6,capturedBytes=4,truncated=True,sha256=hashlib.sha256(b"abcdef").hexdigest()))
    def test_bounded_tail_preserves_final_output(self):
        a,b=StreamEvidence(4,5),StreamEvidence(4,5)
        a.feed(b"abcdefghi")
        b.feed(b"abc")
        b.feed(b"def")
        b.feed(b"ghi")
        self.assertEqual(a.snapshot(),b.snapshot())
        self.assertEqual(a.snapshot()["text"],"abcd")
        self.assertEqual(a.snapshot()["tailText"],"efghi")
        self.assertEqual(a.snapshot()["tailCapturedBytes"],5)
        self.assertEqual(a.snapshot()["sha256"],hashlib.sha256(b"abcdefghi").hexdigest())
    def test_tail_not_needed_when_untruncated(self):
        s=StreamEvidence(20,5)
        s.feed(b"short")
        self.assertNotIn("tailText",s.snapshot())
    def test_invalid_tail_limit(self):
        for n in (-1,True,8193):
            with self.assertRaises(ValueError):
                StreamEvidence(4,n)
    def test_empty(self):
        self.assertEqual(StreamEvidence().snapshot()["sha256"],hashlib.sha256(b"").hexdigest())
    def test_chunk_independence(self):
        a,b=StreamEvidence(3),StreamEvidence(3)
        a.feed(b"abcdef")
        b.feed(b"ab")
        b.feed(b"cdef")
        self.assertEqual(a.snapshot(),b.snapshot())
    def test_receipt(self):
        self.assertEqual(seal_receipt({"a":1,"b":2}),seal_receipt({"b":2,"a":1}))
        self.assertNotEqual(seal_receipt({"a":1})["receiptSha256"],seal_receipt({"a":2})["receiptSha256"])
    def test_reseal_rejected(self):
        with self.assertRaises(ValueError):
            seal_receipt(seal_receipt({"a":1}))
    def test_invalid_limits(self):
        for n in (0,True,1048577):
            with self.assertRaises(ValueError):
                StreamEvidence(n)

    def test_browser_artifact_custody(self):
        import tempfile,base64
        from pathlib import Path
        from execution_evidence import browser_artifacts
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'.local-dev/foundry/box-first-spark/attempt-test'
            root.mkdir(parents=True)
            for name in ('job.json','receipt.json','manifest.json'):
                (root/name).write_bytes(b'{}')
            (root/'shots').mkdir()
            (root/'shots'/'a.png').write_bytes(b'original')
            result=browser_artifacts(Path(tmp))
            self.assertEqual(result['status'],'captured')
            self.assertEqual(base64.b64decode(result['files'][-1]['base64']),b'original')
            self.assertEqual(browser_artifacts(Path(tmp),limit=6)['status'],'partial')
            (root/'shots'/'link.png').symlink_to('/etc/passwd')
            self.assertEqual(browser_artifacts(Path(tmp))['status'],'partial')
