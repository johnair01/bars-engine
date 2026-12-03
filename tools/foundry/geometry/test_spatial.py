import unittest, copy, json
from pathlib import Path
from spatial import inspect_surface, inspect_edges, measure_transition, check_footprint
class SpatialTests(unittest.TestCase):
    def setUp(self):
        self.f=json.loads(Path(__file__).with_name("offset-terrace.json").read_text())
        self.s=self.f["fixed"]
        self.r=dict(x0=14,x1=22,z0=8,z1=15,axis="-z",ya=0,yb=.8571)
    def test_surface(self):
        s=inspect_surface(self.s,"terrace")
        self.assertEqual((s["widthX"],s["widthZ"],s["elevation"]),(8,6,.8571))
    def test_edges(self):
        e=inspect_edges(self.s,"terrace")
        self.assertEqual([x["length"] for x in e],[6,6,8,8])
        self.assertEqual([x["outward"] for x in e],["-x","+x","-z","+z"])
        self.assertEqual(e[3]["start"],[14,8])
    def test_transition(self):
        self.assertAlmostEqual(measure_transition(self.s,"court","terrace",.125)["minimumRun"],6.8568)
        self.s[1]["top"]=1.2
        self.assertAlmostEqual(measure_transition(self.s,"court","terrace",.125)["minimumRun"],9.6)
        self.assertAlmostEqual(measure_transition(self.s,"terrace","court",.125)["deltaY"],-1.2)
    def test_contact(self):
        r=check_footprint(self.f,self.r)
        self.assertEqual((r["run"],r["width"]),(7,8))
        self.assertTrue(r["insideBounds"] and r["gradeWithinLimit"] and r["widthWithinLimit"])
        self.assertFalse(r["protectedIntersection"])
        self.assertEqual(r["elevatedSlabOverlaps"],[])
    def test_overlap(self):
        r=check_footprint(self.f,dict(self.r,x0=10,z0=7))
        self.assertTrue(r["protectedIntersection"])
        self.assertEqual(r["elevatedSlabOverlaps"],["terrace"])
    def test_grade_width_bounds(self):
        r=check_footprint(self.f,dict(self.r,x1=16,z1=10,yb=1.2))
        self.assertFalse(r["gradeWithinLimit"] or r["widthWithinLimit"])
        self.assertFalse(check_footprint(self.f,dict(self.r,x1=25))["insideBounds"])
    def test_rotation(self):
        f=copy.deepcopy(self.f)
        def swap(b):
            b["x0"],b["z0"],b["x1"],b["z1"]=b["z0"],b["x0"],b["z1"],b["x1"]
        for b in [f["bounds"],f["protected"],*f["fixed"]]: swap(b)
        r=dict(self.r,axis="-x");swap(r)
        self.assertEqual(check_footprint(f,r),check_footprint(self.f,self.r))
        self.assertEqual(inspect_surface(f["fixed"],"terrace")["widthX"],6)
    def test_translation(self):
        f=copy.deepcopy(self.f);r=dict(self.r)
        for b in [f["bounds"],f["protected"],*f["fixed"],r]:
            for k in ("x0","x1"): b[k]+=30
            for k in ("z0","z1"): b[k]-40
        self.assertEqual(check_footprint(f,r),check_footprint(self.f,self.r))
    def test_invalid(self):
        for patch in (dict(axis=42),dict(x1=14),dict(yb=-1),dict(x0=float("nan"))):
            with self.assertRaises(ValueError): check_footprint(self.f,dict(self.r,**patch))
        with self.assertRaises(ValueError): inspect_surface(self.s,"missing")
        with self.assertRaises(ValueError): inspect_surface(self.s+self.s,"court")
        with self.assertRaises(ValueError): measure_transition(self.s,"court","terrace",0)
    def test_purity(self):
        before=copy.deepcopy((self.f,self.r))
        a=check_footprint(self.f,self.r)
        self.assertEqual(a,check_footprint(self.f,self.r))
        inspect_edges(self.s,"terrace")
        measure_transition(self.s,"court","terrace",.125)
        self.assertEqual((self.f,self.r),before)
if __name__=="__main__": unittest.main()
