import unittest
from dispatcher import Candidate

class DispatcherTests(unittest.TestCase):
    def test_grant(self):
        c=Candidate(["slab"])
        with self.assertRaises(ValueError): c.invoke("disc",{})
        self.assertEqual(c.snapshot(),[])
    def test_duplicate_atomic(self):
        c=Candidate(["slab"])
        args=dict(id="a",x0=0,z0=0,x1=3,z1=3,top=0,role="floor")
        c.invoke("slab",args)
        before=c.snapshot()
        with self.assertRaises(ValueError): c.invoke("slab",args)
        self.assertEqual(c.snapshot(),before)
    def test_budget(self):
        c=Candidate([])
        for _ in range(40):
            with self.assertRaises(ValueError): c.invoke("slab",{})
        with self.assertRaisesRegex(ValueError,"budget"): c.invoke("slab",{})
    def test_bad_args(self):
        c=Candidate(["slab"])
        with self.assertRaises(ValueError): c.invoke("slab",{"unexpected":1})
