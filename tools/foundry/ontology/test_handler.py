import json
import unittest
from handler import run, EXPECTED, MAX_INPUT
def pinned(name): return EXPECTED[name]
class HandlerTests(unittest.TestCase):
    def test_missing(self):
        def missing(name): raise LookupError(name)
        self.assertEqual(run(b'{}',missing)['reason'],'dependency-unavailable')
    def test_mismatch(self): self.assertEqual(run(b'{}',lambda _: '0')['reason'],'dependency-version')
    def test_size(self): self.assertEqual(run(b' '* (MAX_INPUT+1),pinned)['status'],'refused')
    def test_duplicate(self): self.assertEqual(run(b'{"coverage":{},"coverage":{},"record":{}}',pinned)['status'],'refused')
    def test_nonfinite(self): self.assertEqual(run(b'{"coverage":NaN,"record":{}}',pinned)['status'],'refused')
    def test_extra(self): self.assertEqual(run(b'{"coverage":{},"record":{},"command":"x"}',pinned)['status'],'refused')
    def test_observation(self):
        from canonical import OWNERS
        from test_qualifier import BASE
        raw=json.dumps({'coverage':{k:'fixture' for k in OWNERS},'record':BASE}).encode()
        r=run(raw,pinned)
        self.assertEqual(r['status'],'observed')
        self.assertTrue(r['accepted'])
        self.assertFalse(r['authorityGranted'])
        self.assertFalse(r['truthVerified'])
        self.assertEqual(r,run(raw,pinned))
