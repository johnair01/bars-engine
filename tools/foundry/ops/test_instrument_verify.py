import copy
import unittest
from instrument_receipt import seal, execute
from instrument_verify import verify

COMMIT = "a"*40
TICKET = "ticket-1"

def fixture(_):
    return {"operation":"foundry/instrument-use@1","undertaking":"fertilization",
            "model":"qwen2.5:7b","modelTokens":205,"selected":["check_evidence"],
            "result":{"outcome":"unsupported","source":"Apprentice 006","creative_candidate":True},
            "verdict":"pass","scope":"synthetic_fixture_only","persistentWrite":False}

class VerifyTests(unittest.TestCase):
    def setUp(self):
        self.receipt=execute(TICKET,COMMIT,"fertilization",fixture)
    def test_valid(self):
        self.assertTrue(verify(self.receipt,TICKET,COMMIT)["accepted"])
    def test_unsealed_change(self):
        self.receipt["modelTokens"]=206
        self.assertFalse(verify(self.receipt,TICKET,COMMIT)["checks"]["integrity"])
    def test_resealed_false_evidence(self):
        self.receipt["evidence"]["result"]["outcome"]="supported"
        r=verify(seal(self.receipt),TICKET,COMMIT)
        self.assertTrue(r["checks"]["integrity"])
        self.assertFalse(r["accepted"])
    def test_wrong_ticket(self):
        self.assertFalse(verify(self.receipt,"other",COMMIT)["accepted"])
    def test_wrong_commit(self):
        self.assertFalse(verify(self.receipt,TICKET,"b"*40)["accepted"])
    def test_scope(self):
        for key,value in [("persistentWrite",True),("scope","production")]:
            r=copy.deepcopy(self.receipt)
            r["evidence"][key]=value
            self.assertFalse(verify(seal(r),TICKET,COMMIT)["accepted"])
    def test_accounting(self):
        for value in [0,-1,True,4217,206]:
            r=dict(self.receipt,modelTokens=value)
            self.assertFalse(verify(seal(r),TICKET,COMMIT)["accepted"])
    def test_malformed(self):
        for value in [None,[],{},{"evidence":[]},{"outputSha256":1}]:
            self.assertFalse(verify(value,TICKET,COMMIT)["accepted"])
    def test_false_success(self):
        r=dict(self.receipt,exitCode=1)
        self.assertFalse(verify(seal(r),TICKET,COMMIT)["accepted"])
if __name__=="__main__":
    unittest.main()
