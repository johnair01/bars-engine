import unittest
from canonical import OWNERS,qualify_coverage
class CoverageTests(unittest.TestCase):
    def setUp(self): self.base={k:'synthetic fixture' for k in OWNERS}
    def test_complete(self): self.assertTrue(qualify_coverage(self.base)['accepted'])
    def test_missing_each(self):
        for k in OWNERS:
            with self.subTest(k=k): self.assertFalse(qualify_coverage({a:b for a,b in self.base.items() if a!=k})['accepted'])
    def test_extra(self): self.assertFalse(qualify_coverage(dict(self.base,authorityGranted=True))['accepted'])
    def test_empty(self):
        for v in (None,' ',[],{}): self.assertFalse(qualify_coverage(dict(self.base,design_intent=v))['accepted'])
    def test_owner(self): self.assertEqual(qualify_coverage(self.base)['owners']['design_intent'],'diplomat')
    def test_deterministic(self): self.assertEqual(qualify_coverage(self.base),qualify_coverage(dict(reversed(list(self.base.items())))))
    def test_no_authority(self): self.assertFalse(qualify_coverage(self.base)['authorityGranted']);self.assertFalse(qualify_coverage(self.base)['truthVerified'])
    def test_nonfinite(self): self.assertFalse(qualify_coverage(dict(self.base,design_intent=float('nan')))['accepted'])
