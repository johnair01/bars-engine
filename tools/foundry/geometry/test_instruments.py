import unittest
from instruments import slab, disc, ramp, blocker, stair, compose

class GeometryTests(unittest.TestCase):
    def test_slab(self):
        self.assertEqual(slab("floor",0,0,4,5,0,"floor"),dict(id="floor",kind="slab",x0=0,z0=0,x1=4,z1=5,y0=0,top=0,role="floor"))
    def test_disc(self):
        self.assertEqual(disc("ring",1,2,3,.171428,"arena")["top"],.1714)
    def test_ramp_axes(self):
        for axis in ("+x","-x","+z","-z"):
            self.assertEqual(ramp("r",0,0,8,8,axis,0,1)["axis"],axis)
    def test_steep_ramp(self):
        with self.assertRaises(ValueError): ramp("r",0,0,7,3,"+x",0,1)
    def test_blocker(self):
        self.assertEqual(blocker("wall",0,0,1,4,0,2,"wall")["y1"],2)
    def test_stair_axes(self):
        for axis in ("+x","-x","+z","-z"):
            s=stair("s",(0,3),0,axis,0,(5,))
            self.assertEqual(s["end"],1.4 if axis[0]=="+" else -1.4)
            self.assertEqual(s["top"],.8571)
            self.assertEqual(len(s["solids"]),5)
    def test_inherited_flights(self):
        s=stair("S1",(-24,-20),3.6,"-z",0)
        self.assertEqual(s["end"],-8)
        self.assertEqual(s["top"],6)
        self.assertEqual(len(s["solids"]),36)
        self.assertEqual(s["solids"][18]["id"],"S1-landing")
    def test_multiple_landings(self):
        s=stair("s",(0,3),0,"+x",0,(2,2,2))
        self.assertEqual(len(compose(s["solids"])),8)
    def test_duplicate(self):
        s=disc("a",0,0,1,0,"floor")
        with self.assertRaises(ValueError): compose([s],[s])
    def test_invalid(self):
        for v in (float("nan"),float("inf"),True,1001):
            with self.assertRaises(ValueError): slab("a",v,0,2,3,0,"floor")
        with self.assertRaises(ValueError): slab("a",2,0,1,3,0,"floor")
        with self.assertRaises(ValueError): stair("s",(0,3),0,"y",0)
        with self.assertRaises(ValueError): stair("s",(0,3),0,"+x",0,(201,))
    def test_replay(self):
        self.assertEqual(stair("s",(0,3),0,"+z",0),stair("s",(0,3),0,"+z",0))

if __name__=="__main__": unittest.main()
