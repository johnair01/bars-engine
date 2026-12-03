import unittest, copy
from attachment import diagnose_attachment
class AttachmentTests(unittest.TestCase):
    def setUp(self):
        self.s=[dict(id="target",kind="slab",x0=10,x1=18,z0=10,z1=18,y0=0,top=1)]
        self.r=dict(x0=2,x1=10,z0=11,z1=15,axis="+x",ya=0,yb=1)
    def check(self,**kw):
        return diagnose_attachment(self.s,"target",dict(self.r,**kw))
    def test_four_axes(self):
        for r in (self.r,dict(self.r,x0=18,x1=26,axis="-x"),
                  dict(self.r,x0=11,x1=15,z0=2,z1=10,axis="+z"),
                  dict(self.r,x0=11,x1=15,z0=18,z1=26,axis="-z")):
            with self.subTest(r=r):
                a=diagnose_attachment(self.s,"target",r)
                self.assertTrue(a["highEndAtFacingBoundary"])
                self.assertEqual(a["boundaryCrossings"][0]["heightMismatch"],0)
    def test_partial(self):
        self.assertEqual(self.check(z0=8,z1=12)["transverseOverlap"],2)
    def test_buried(self):
        a=self.check(x0=12,x1=16)
        self.assertFalse(a["highEndAtFacingBoundary"])
        self.assertEqual(a["boundaryCrossings"],[])
    def test_crossing(self):
        a=self.check(x0=6,x1=14)
        self.assertAlmostEqual(a["boundaryCrossings"][0]["heightMismatch"],.5)
        self.assertFalse(a["highEndAtFacingBoundary"])
    def test_disjoint(self):
        a=self.check(z0=1,z1=5)
        self.assertEqual(a["transverseOverlap"],0)
        self.assertEqual(a["boundaryCrossings"],[])
    def test_height(self):
        self.assertAlmostEqual(self.check(yb=.8)["highEndHeightMismatch"],.2)
    def test_corner(self):
        self.assertFalse(self.check(z0=6,z1=10)["highEndAtFacingBoundary"])
    def test_translation(self):
        a=self.check()
        s=copy.deepcopy(self.s);r=dict(self.r)
        for b in [s[0],r]:
            for k in ("x0","x1"): b[k]+=30
            for k in ("z0","z1"): b[k]-20
        c=diagnose_attachment(s,"target",r)
        self.assertEqual(c["highEndCoordinate"],a["highEndCoordinate"]+30)
        self.assertEqual(c["boundaryCrossings"][0]["heightMismatch"],0)
        self.assertEqual(c["transverseOverlap"],a["transverseOverlap"])
    def test_invalid(self):
        for p in (dict(axis="x"),dict(x1=2),dict(yb=0)):
            with self.assertRaises(ValueError): self.check(**p)
    def test_purity(self):
        before=copy.deepcopy((self.s,self.r))
        self.assertEqual(self.check(),self.check())
        self.assertEqual((self.s,self.r),before)
if __name__=="__main__": unittest.main()
