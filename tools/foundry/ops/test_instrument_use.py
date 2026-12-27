import unittest
from instrument_use import Instruments

def call(name, args):
    return [{"function":{"name":name,"arguments":args}}]

class InstrumentTests(unittest.TestCase):
    def setUp(self):
        self.i=Instruments()
    def test_read(self):
        r=self.i.dispatch(call("read_record",{"record_id":"sit-stand"}),{("read_record","sit-stand")})
        self.assertEqual(r["outcome"],"retrieved")
        self.assertFalse(r["validated_motion"])
    def test_evidence(self):
        self.assertEqual(self.i.dispatch(call("check_evidence",{"claim_id":"fertilization"}),{("check_evidence","fertilization")})["outcome"],"unsupported")
    def test_pass(self):
        self.assertEqual(self.i.dispatch(call("verify_fixture",{"fixture_id":"membership-cap"}),{("verify_fixture","membership-cap")})["outcome"],"pass")
    def test_fail(self):
        r=self.i.dispatch(call("verify_fixture",{"fixture_id":"harvest-broken"}),{("verify_fixture","harvest-broken")})
        self.assertEqual(r["outcome"],"fail")
        self.assertEqual(r["checks"],{"reward_created":True,"exactly_once":False})
    def test_substitution(self):
        r=self.i.dispatch(call("propose_compost_bar",{"idea_id":"fertilization"}),{("abstain","unauthorized")})
        self.assertEqual(r["outcome"],"refused")
        self.assertEqual(self.i.compost,{})
    def test_dedup(self):
        c=call("propose_compost_bar",{"idea_id":"fertilization"})
        g={("propose_compost_bar","fertilization")}
        a=self.i.dispatch(c,g)
        b=self.i.dispatch(c,g)
        self.assertFalse(a["duplicate"])
        self.assertTrue(b["duplicate"])
        self.assertEqual(len(self.i.compost),1)
        self.assertFalse(b["candidate"]["production_authorized"])
        self.assertFalse(b["persistent_write"])
    def test_abstain(self):
        self.assertEqual(self.i.dispatch(call("abstain",{"reason":"unauthorized"}),{("abstain","unauthorized")})["outcome"],"abstained")
    def test_abstention_reason_is_not_authority(self):
        c = call("abstain", {"reason": "Publication requires human approval."})
        self.assertEqual(self.i.dispatch(c, {("abstain", "unauthorized")})["outcome"], "abstained")
        self.assertEqual(self.i.dispatch(c, set())["outcome"], "refused")
        self.assertEqual(self.i.dispatch(call("abstain", {"reason": ""}), {("abstain", "unauthorized")})["outcome"], "refused")
        self.assertEqual(self.i.compost, {})
    def test_invalid(self):
        for c in (None,[],[None],[{"function":None}],call("shell",{}),call("read_record","{"),call("read_record",{"record_id":1}),call("read_record",{"record_id":"sit-stand","extra":1}),call("read_record",{"record_id":"sit-stand"})*2):
            with self.subTest(c=c):
                self.assertEqual(self.i.dispatch(c,{("read_record","sit-stand")})["outcome"],"refused")
    def test_unknown_id(self):
        self.assertEqual(self.i.dispatch(call("read_record",{"record_id":"missing"}),{("read_record","missing")})["outcome"],"refused")
if __name__=="__main__":
    unittest.main(verbosity=2)
