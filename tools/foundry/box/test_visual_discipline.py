import unittest
from dataclasses import replace
from visual_discipline import VisualContext, Attestation, evaluate, acceptance

class VisualDisciplineTests(unittest.TestCase):
    def setUp(self):
        self.c=VisualContext("VG3-001","a"*40,"b"*64,"c"*64,"d"*64,"BC-fixed")
        self.e=Attestation(self.c.cycle,self.c.source,self.c.contract,"vertical fissures","e"*64,"reference comparison","retain")
        self.artifacts={self.c.reference:dict(sha256=self.c.reference,kind="reference",bytesVerified=True),self.c.previous:dict(sha256=self.c.previous,kind="render",bytesVerified=True,camera=self.c.camera),self.e.render:dict(sha256=self.e.render,kind="render",bytesVerified=True,camera=self.c.camera,source=self.c.source,cycle=self.c.cycle)}
        self.deliveries={(identity,phase):dict(cycle=self.c.cycle,contract=self.c.contract,sha256=identity,phase=phase,pixelsDelivered=True) for identity,phase in [(self.c.reference,"before"),(self.c.previous,"before"),(self.c.reference,"after"),(self.e.render,"after")]}
    def delivery(self,cycle,contract,identity,phase):
        return self.deliveries.get((identity,phase))
    def eval(self,e=None):
        return evaluate(self.c,e or self.e,self.artifacts.get,self.delivery)
    def adapter(self,base=True):
        return acceptance(lambda req,receipt:base,lambda req,receipt:self.c,lambda req,receipt:self.e,self.artifacts.get,self.delivery)
    def test_complete(self):
        self.assertEqual(self.eval().status,"eligible")
        self.assertTrue(self.adapter()(dict(commit=self.c.source),{}))
    def test_missing_before(self):
        del self.deliveries[self.c.reference,"before"]
        self.assertEqual(self.eval().code,"reference_missing")
    def test_stale_contract(self):
        self.assertEqual(self.eval(replace(self.e,contract="f"*64)).code,"stale_context")
    def test_wrong_camera(self):
        self.artifacts[self.e.render]["camera"]="different"
        self.assertEqual(self.eval().code,"render_invalid")
    def test_no_pixels(self):
        self.deliveries[self.c.reference,"after"]["pixelsDelivered"]=False
        self.assertEqual(self.eval().code,"comparison_missing")
    def test_nonexistent(self):
        self.assertEqual(self.eval(replace(self.e,render="f"*64)).code,"render_invalid")
    def test_same_render(self):
        self.assertEqual(self.eval(replace(self.e,render=self.c.previous)).code,"render_invalid")
    def test_unverified_bytes(self):
        self.artifacts[self.e.render]["bytesVerified"]=False
        self.assertEqual(self.eval().code,"render_invalid")
    def test_no_comparison(self):
        self.assertEqual(self.eval(replace(self.e,after="")).code,"comparison_missing")
    def test_repair_not_qualified(self):
        self.e=replace(self.e,disposition="repair")
        self.assertEqual(self.eval().status,"eligible")
        self.assertFalse(self.adapter()(dict(commit=self.c.source),{}))
    def test_base_reject(self):
        self.assertFalse(self.adapter(False)(dict(commit=self.c.source),{}))
    def test_wrong_revision(self):
        self.assertFalse(self.adapter()(dict(commit="f"*40),{}))
    def test_resume(self):
        self.assertEqual(self.eval(replace(self.e,render=None)).next,"manufacture_and_render")
    def test_recheck_after_invalidation(self):
        accept=self.adapter()
        self.assertTrue(accept(dict(commit=self.c.source),{}))
        del self.deliveries[self.c.reference,"after"]
        self.assertFalse(accept(dict(commit=self.c.source),{}))
if __name__=="__main__": unittest.main()
