import hashlib
import unittest
from execution_evidence import StreamEvidence, seal_receipt

class EvidenceTests(unittest.TestCase):
    def test_truncation(self):
        s=StreamEvidence(4)
        s.feed(b"abc")
        s.feed(b"def")
        self.assertEqual(s.snapshot(),dict(text="abcd",bytes=6,capturedBytes=4,truncated=True,sha256=hashlib.sha256(b"abcdef").hexdigest()))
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
